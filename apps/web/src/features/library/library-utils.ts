import { formatDossierNumber, type ClientStatus } from '@dc/shared';
import type { ClientRecord, SessionRecord } from '../../local/entities';

export type LibraryViewMode = 'raft' | 'lista';
export type LibraryStatusFilter = 'toate' | ClientStatus;

export const LIBRARY_VIEW_STORAGE_KEY = 'dc.library.view';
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

export function filterAndSortClients(
  clients: readonly ClientRecord[],
  query: string,
  status: LibraryStatusFilter,
  supervisionOnly = false,
): ClientRecord[] {
  const normalizedQuery = normalizeSearch(query);

  const filtered = clients.filter((client) => {
    if (status !== 'toate' && client.data.status !== status) {
      return false;
    }
    if (supervisionOnly && !client.data.supervision) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }

    const dossierFormatted = formatDossierNumber(client.data.number).toLowerCase();
    const rawNumber = String(client.data.number);
    const hashRawNumber = `#${rawNumber}`;

    return (
      normalizeSearch(client.data.code).includes(normalizedQuery) ||
      normalizeSearch(client.data.reason).includes(normalizedQuery) ||
      normalizeSearch(client.data.notes).includes(normalizedQuery) ||
      dossierFormatted.includes(normalizedQuery) ||
      rawNumber.includes(normalizedQuery) ||
      hashRawNumber.includes(normalizedQuery)
    );
  });

  return filtered.sort((a, b) => {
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
