import {
  addDaysIso,
  expandAppointmentOccurrences,
  formatDossierNumber,
  type ClientStatus,
  type ShelfSort,
} from '@terafolio/shared';
import type { ClientRecord, SessionRecord, AppointmentRecord } from '../../local/entities';
import { adoptKey } from '../../local/legacy-keys';

export type LibraryViewMode = 'raft' | 'lista';
export type LibraryStatusFilter = 'toate' | ClientStatus;
export const sortLabels: Record<ShelfSort, string> = {
  standard: 'Marcate primele, apoi după status',
  manual: 'Ordinea mea',
  name: 'Nume (A–Z)',
  code: 'Cod (A–Z)',
  newest: 'Cele mai noi dosare',
  next: 'Următoarea programare (90 de zile)',
  session: 'Ultima ședință',
  count: 'Cele mai multe ședințe',
};
export const scheduleLabels = {
  all: 'Toate',
  today: 'Programare azi',
  soon: 'Următoarele 7 zile',
  none: 'Fără programare în următoarele 90 de zile',
};
export type Filters = { schedule: keyof typeof scheduleLabels; drafts: boolean; pinned: boolean };
export const clearFilters: Filters = { schedule: 'all', drafts: false, pinned: false };
const collator = new Intl.Collator('ro', { numeric: true, sensitivity: 'base' });
export function appointmentCaption(when: string | undefined, today: string) {
  if (!when) return '';
  return (
    (when.startsWith(today) ? 'Azi' : when.slice(8, 10) + '.' + when.slice(5, 7)) +
    ' · ' +
    when.slice(11, 16)
  );
}

/** Every dossier keeps the same bookcloth wherever it stands on the shelf. */
export const CLOTHS = 6;
export function clothOf(data: { number: number }) {
  return String(data.number % CLOTHS);
}

export function practiceIndex(
  appointments: readonly AppointmentRecord[],
  sessions: readonly SessionRecord[],
  today: string,
  at = '00:00',
) {
  const next = new Map<string, string>(),
    last = new Map<string, string>(),
    counts = new Map<string, number>(),
    drafts = new Set<string>(),
    todayIds = new Set<string>();
  const day: { id: string; start: string; end: string }[] = [];
  const horizon = addDaysIso(today, 89);
  for (const a of appointments) {
    if (a.deletedHlc !== null) continue;
    for (const o of expandAppointmentOccurrences(a.id, a.data, today, horizon)) {
      if (o.status === 'anulata') continue;
      if (o.effectiveDate === today) todayIds.add(o.clientId);
      if (o.status !== 'programata' && o.status !== 'confirmata') continue;
      if (o.endDate === today && o.endTime <= at) continue;
      if (o.effectiveDate === today)
        day.push({ id: o.clientId, start: o.startTime, end: o.endTime });
      const when = o.effectiveDate + ' ' + o.startTime;
      if (when < (next.get(o.clientId) ?? '~')) next.set(o.clientId, when);
    }
  }
  for (const s of sessions) {
    if (s.deletedHlc !== null) continue;
    const { clientId, date, status } = s.data;
    counts.set(clientId, (counts.get(clientId) ?? 0) + 1);
    if (status === 'in_lucru') drafts.add(clientId);
    if (date > (last.get(clientId) ?? '')) last.set(clientId, date);
  }
  return {
    day: day.sort((a, b) => a.start.localeCompare(b.start)),
    next,
    last,
    drafts,
    todayIds,
    weekEnd: addDaysIso(today, 6),
    counts,
  };
}
type Index = ReturnType<typeof practiceIndex>;
export function orderClients(
  clients: ClientRecord[],
  sort: ShelfSort,
  order: readonly string[] | undefined,
  index: Index,
) {
  if (sort === 'standard') return clients;
  const ranks = new Map(order?.map((id, i) => [id, i]));
  return clients.sort((a, b) => {
    switch (sort) {
      case 'manual':
        return (ranks.get(a.id) ?? ranks.size) - (ranks.get(b.id) ?? ranks.size);
      case 'name':
        return collator.compare(
          a.data.displayName?.trim() || a.data.code,
          b.data.displayName?.trim() || b.data.code,
        );
      case 'code':
        return collator.compare(a.data.code, b.data.code);
      case 'newest':
        return b.createdAt - a.createdAt || b.data.number - a.data.number;
      case 'next':
        return (index.next.get(a.id) ?? '9999').localeCompare(index.next.get(b.id) ?? '9999');
      case 'session':
        return (index.last.get(b.id) ?? '').localeCompare(index.last.get(a.id) ?? '');
      case 'count':
        return (index.counts.get(b.id) ?? 0) - (index.counts.get(a.id) ?? 0);
    }
  });
}
export function matchesFilters(c: ClientRecord, f: Filters, index: Index) {
  if ((f.drafts && !index.drafts.has(c.id)) || (f.pinned && !c.data.pinned)) return false;
  const next = index.next.get(c.id);
  switch (f.schedule) {
    case 'all':
      return true;
    case 'today':
      return index.todayIds.has(c.id);
    case 'soon':
      return !!next && next.slice(0, 10) <= index.weekEnd;
    case 'none':
      return !next;
  }
}
/** Leave hidden dossiers in place, even when reordering a filtered subset. */
export function moveVisible(
  all: readonly string[],
  visible: readonly string[],
  source: string,
  target: string,
) {
  const from = visible.indexOf(source),
    to = visible.indexOf(target);
  if (from < 0 || to < 0 || from === to) return;
  const moved = [...visible],
    subset = new Set(visible);
  moved.splice(from, 1);
  moved.splice(to, 0, source);
  let i = 0;
  return all.map((id) => (subset.has(id) ? (moved[i++] ?? id) : id));
}

export const LIBRARY_VIEW_STORAGE_KEY = 'terafolio.library.view';
adoptKey('localStorage', 'dc.library.view', LIBRARY_VIEW_STORAGE_KEY);
export const DESKTOP_AUTO_LIST_THRESHOLD = 40;

const STATUS_RANK: Record<ClientStatus, number> = {
  activ: 0,
  pauza: 1,
  incheiat: 2,
};

export function readStoredLibraryViewMode(): LibraryViewMode | null {
  try {
    const raw = localStorage.getItem(LIBRARY_VIEW_STORAGE_KEY);
    if (raw === 'raft' || raw === 'lista') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

export function readLibraryViewMode(isDesktop: boolean, clientCount: number): LibraryViewMode {
  const stored = readStoredLibraryViewMode();
  if (stored !== null) {
    return stored;
  }
  return isDesktop && clientCount > DESKTOP_AUTO_LIST_THRESHOLD ? 'lista' : 'raft';
}

export function writeLibraryViewMode(mode: LibraryViewMode): void {
  try {
    localStorage.setItem(LIBRARY_VIEW_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Scope normalized fields to one mounted library. New immutable records and
// redacted clients never reuse an older version's text.
export function createClientSearch() {
  const cache = new WeakMap<ClientRecord, string[]>();
  return (
    clients: readonly ClientRecord[],
    query: string,
    status: LibraryStatusFilter,
    supervisionOnly = false,
  ) => {
    const needle = normalizeSearch(query);
    return clients.filter((client) => {
      if (status !== 'toate' && client.data.status !== status) return false;
      if (supervisionOnly && !client.data.supervision) return false;
      if (!needle) return true;
      let terms = cache.get(client);
      if (!terms) {
        const { code, displayName, reason, notes, number } = client.data;
        terms = [
          normalizeSearch(code),
          normalizeSearch(displayName ?? ''),
          normalizeSearch(reason),
          normalizeSearch(notes),
          formatDossierNumber(number).toLowerCase(),
          '#' + number,
        ];
        cache.set(client, terms);
      }
      return terms.some((term) => term.includes(needle));
    });
  };
}

export function filterAndSortClients(
  clients: readonly ClientRecord[],
  query: string,
  status: LibraryStatusFilter,
  supervisionOnly = false,
): ClientRecord[] {
  return createClientSearch()(clients, query, status, supervisionOnly).sort((a, b) => {
    if (a.data.pinned !== b.data.pinned) {
      return a.data.pinned ? -1 : 1;
    }
    const statusDiff = STATUS_RANK[a.data.status] - STATUS_RANK[b.data.status];
    if (statusDiff !== 0) {
      return statusDiff;
    }
    if (a.data.number !== b.data.number) {
      return a.data.number - b.data.number;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function countSessionsByClient(sessions: readonly SessionRecord[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    const prev = counts.get(session.data.clientId) ?? 0;
    counts.set(session.data.clientId, prev + 1);
  }
  return counts;
}
