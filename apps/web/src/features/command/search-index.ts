import { addDaysIso, formatClientLabel, formatProtocolNumber } from '@terafolio/shared';
import type { Found } from '../../lib/found';
import type { AppointmentRecord, ClientRecord, SessionRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { collectOccurrencesInRange, formatAppointmentClient } from '../calendar/calendar-utils';

const APPOINTMENT_WINDOW_DAYS = 60;
const DEFAULT_APPOINTMENT_LIMIT = 30;

const BUCHAREST_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Bucharest',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function formatIsoToRoDate(isoDate: string): string {
  return `${isoDate.slice(8, 10)}.${isoDate.slice(5, 7)}.${isoDate.slice(0, 4)}`;
}

const DOSSIER_TEXTS = [
  'reason',
  'notes',
  'planGoals',
  'planApproach',
  'planEvolution',
  'planFollowUp',
] as const;
const SESSION_TEXTS = ['q1', 'q2', 'q3', 'q4', 'q5', 'noteDraft'] as const;
type TextField = (typeof DOSSIER_TEXTS)[number] | (typeof SESSION_TEXTS)[number];
const fieldNames: Record<TextField, string> = {
  ...t.conflicts.fields,
  reason: t.dossier.fields.reason,
};

interface Context {
  clients: readonly ClientRecord[];
  sessions: readonly SessionRecord[];
  appointments?: readonly AppointmentRecord[];
  todayIso?: string;
  activeClientId?: string | undefined;
  activeSessionId?: string | undefined;
  focusMode?: boolean;
}
type Action = keyof typeof t.command.actions;
/** A piece of someone's notes. Without a match it starts at the beginning and marks nothing. */
export interface Passage {
  field: TextField;
  text: string;
  start: number;
  end: number;
}
export type CommandItem = { label: string; detail?: string; passage?: Passage | undefined } & (
  | { group: 'actions'; action: Action }
  | { group: 'dossiers' | 'protocols'; id: string }
  | { group: 'appointments'; appointmentId: string; date: string }
);
const GROUPS = ['actions', 'dossiers', 'protocols', 'appointments'] as const;

const letters = new Map<string, string>();
function foldLetter(char: string) {
  let base = letters.get(char);
  if (base === undefined) {
    base = /\s/.test(char) ? ' ' : char.normalize('NFD').charAt(0).toLowerCase();
    letters.set(char, base);
  }
  return base;
}
/** Plain lowercase letters, one for each original, so a match can be shown and opened in place. */
export function fold(text: string): string {
  return text.replace(/[^ -~]/g, foldLetter).toLowerCase();
}

/** Finds a word from its beginning: "ana" is in "anamneză", not in "săptămâna". */
function wordAt(text: string, word: string) {
  let at = text.indexOf(word);
  while (at > 0) {
    const before = text.charCodeAt(at - 1);
    if (!((before >= 97 && before <= 122) || (before >= 48 && before <= 57))) break;
    at = text.indexOf(word, at + 1);
  }
  return at;
}

interface Entry {
  item: CommandItem;
  /** What the row itself says. */
  head: string;
  /** Narrows a search. On its own it leads to the dossier, not to every session. */
  name: string;
  texts: readonly (readonly [TextField, string])[];
  body?: string;
}

/** Folded once, before the first search that needs it. A line break can only separate texts. */
function bodyOf(entry: Entry) {
  return (entry.body ??= entry.texts.map(([, text]) => fold(text.normalize('NFC'))).join('\n'));
}

function passageAt(entry: Entry, at: number, size: number): CommandItem {
  const body = bodyOf(entry);
  let from = 0;
  let index = 0;
  for (let next = body.indexOf('\n'); next >= 0 && next < at; next = body.indexOf('\n', from)) {
    from = next + 1;
    index++;
  }
  const found = entry.texts[index];
  if (!found) return entry.item;
  const [field, text] = found;
  const passage = { field, text, start: at - from, end: at - from + size };
  return entry.item.group === 'dossiers'
    ? { ...entry.item, detail: fieldNames[field], passage }
    : { ...entry.item, passage };
}

/** The words around a match, short enough for a list. */
export function excerpt({ text: raw, start, end }: Passage) {
  const text = raw.normalize('NFC');
  const from = Math.max(0, start - 40);
  const before = text.slice(from, start);
  const after = text.slice(end, end + 160);
  return {
    before: from ? '…' + before.replace(/^\S*\s+/, '') : before.trimStart(),
    match: text.slice(start, end),
    after: end + 160 < text.length ? after.replace(/\s+\S*$/, '') + '…' : after.trimEnd(),
  };
}

export function placeOf({ field, text, start, end }: Passage): Found {
  // Pasted text can hold its diacritics as separate signs. Then only the field is certain.
  const exact = text.normalize('NFC').length === text.length;
  return { field, start: exact ? start : 0, end: exact ? end : 0, length: text.length };
}

/** Scope this index to the open palette. Never keep its decrypted texts across a lock. */
export function createCommandIndex(ctx: Context) {
  const actions: Action[] = ['newClient'];
  if (ctx.activeClientId) actions.push('newSession');
  actions.push('newAppointment');
  if (ctx.activeSessionId) actions.push(ctx.focusMode ? 'focusExit' : 'focusEnter');
  actions.push('lockNow', 'today', 'library', 'calendar', 'reports', 'financial', 'settings');
  const entries: Entry[] = actions.map((action) => ({
    item: { group: 'actions', action, label: t.command.actions[action] },
    head: fold(t.command.actions[action]),
    name: '',
    texts: [],
  }));
  const clientsById = new Map<string, ClientRecord>();
  for (const client of ctx.clients) {
    const { id, data } = client;
    if (client.deletedHlc === null) clientsById.set(id, client);
    const label = [formatClientLabel(data.number, data.code), data.displayName?.trim()]
      .filter(Boolean)
      .join(' · ');
    entries.push({
      item: {
        group: 'dossiers',
        id,
        label,
        passage: data.reason.trim()
          ? { field: 'reason', text: data.reason, start: 0, end: 0 }
          : undefined,
      },
      head: fold(label),
      name: '',
      texts: DOSSIER_TEXTS.map((field) => [field, data[field]] as const).filter(([, v]) => v),
    });
  }
  const newestFirst = [...ctx.sessions].sort((a, b) =>
    a.data.date < b.data.date ? 1 : a.data.date > b.data.date ? -1 : 0,
  );
  for (const { id, data } of newestFirst) {
    const client = clientsById.get(data.clientId)?.data;
    const name = client?.displayName?.trim() ?? '';
    const code = client ? formatClientLabel(client.number, client.code) : '';
    const detail =
      formatIsoToRoDate(data.date) +
      ' · ' +
      t.dossier.sessions.protocolLabel(formatProtocolNumber(data.protocolNo));
    const texts = SESSION_TEXTS.flatMap((field) => {
      const text = data[field];
      return text?.trim() ? [[field, text] as const] : [];
    });
    const [first] = texts;
    entries.push({
      item: {
        group: 'protocols',
        id,
        label: name || data.clientLabel || code,
        detail,
        passage: first && { field: first[0], text: first[1], start: 0, end: 0 },
      },
      head: fold(`${detail} ${data.clientLabel} ${code}`),
      name: fold(name),
      texts,
    });
  }

  const listed = entries.length;
  const appointments = ctx.appointments ?? [];
  if (appointments.length > 0) {
    const today = ctx.todayIso ?? BUCHAREST_DATE_FORMAT.format(new Date());
    const rangeEnd = addDaysIso(today, APPOINTMENT_WINDOW_DAYS);
    const occurrences = collectOccurrencesInRange(appointments, clientsById, today, rangeEnd);
    for (const occ of occurrences) {
      if (occ.status === 'anulata') continue;
      const client = clientsById.get(occ.clientId);
      if (!client) continue;
      const clientLabel = formatAppointmentClient(client);
      const detail = [
        t.calendar.status[occ.status],
        occ.isRecurring ? t.calendar.recurringBadge : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const label = `${formatIsoToRoDate(occ.effectiveDate)} · ${occ.startTime} · ${clientLabel}`;
      entries.push({
        item: {
          group: 'appointments',
          appointmentId: occ.appointmentId,
          date: occ.effectiveDate,
          label,
          detail,
        },
        head: fold(`${label} ${occ.effectiveDate} ${detail}`),
        name: '',
        texts: [],
      });
    }
  }

  const initial = entries.slice(0, listed + DEFAULT_APPOINTMENT_LIMIT).map((entry) => entry.item);
  let ready = 0;
  /** Folds texts until that moment. Thousands of sessions would otherwise delay the third letter. */
  function prepare(until: number) {
    for (; ready < entries.length && performance.now() < until; ready++) {
      const entry = entries[ready];
      if (entry) bodyOf(entry);
    }
    return ready === entries.length;
  }
  function search(query: string): CommandItem[] {
    const phrase = fold(query.normalize('NFC')).trim().replace(/ +/g, ' ');
    if (!phrase) return initial;
    const words = phrase.split(' ');
    // One or two letters are a code or a number. In a text they would be everywhere.
    const deep = phrase.length > 2;
    // Groups stay together. Inside one, the exact words come before scattered ones.
    const found: CommandItem[][] = [];
    for (const entry of entries) {
      const add = (rank: number, item: CommandItem) =>
        (found[GROUPS.indexOf(entry.item.group) * 3 + rank] ??= []).push(item);
      if (entry.head.includes(phrase)) {
        add(0, entry.item);
        continue;
      }
      const body = deep && entry.texts.length ? bodyOf(entry) : '';
      const at = wordAt(body, phrase);
      if (at >= 0) {
        add(1, passageAt(entry, at, phrase.length));
        continue;
      }
      let own = false;
      let place = -1;
      let size = 0;
      const all = words.every((word) => {
        if (entry.head.includes(word)) return (own = true);
        if (wordAt(entry.name, word) >= 0) return true;
        const at = wordAt(body, word);
        if (at < 0) return false;
        if (word.length > size) [place, size] = [at, word.length];
        return (own = true);
      });
      if (all && own) add(2, place < 0 ? entry.item : passageAt(entry, place, size));
    }
    return found.flat();
  }
  return Object.assign(search, { prepare });
}

export function searchCommandItems(query: string, ctx: Context): CommandItem[] {
  return createCommandIndex(ctx)(query);
}
