import {
  compareIsoDate,
  expandAppointmentOccurrences,
  formatClientLabel,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import type { AppointmentRecord, ClientRecord } from '../../local/entities';
import { adoptKey } from '../../local/legacy-keys';
import { t } from '../../text/ro';

export type CalendarViewMode = 'agenda' | 'saptamana' | 'luna';

export const CALENDAR_VIEW_STORAGE_KEY = 'terafolio.calendar.view';
adoptKey('localStorage', 'dc.calendar.view', CALENDAR_VIEW_STORAGE_KEY);

const MONTHS_SHORT_RO = [
  'ian.',
  'feb.',
  'mar.',
  'apr.',
  'mai',
  'iun.',
  'iul.',
  'aug.',
  'sep.',
  'oct.',
  'nov.',
  'dec.',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

export function isCalendarViewMode(value: string | null): value is CalendarViewMode {
  return value === 'agenda' || value === 'saptamana' || value === 'luna';
}

export function readCalendarViewMode(): CalendarViewMode {
  try {
    const raw = localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY);
    return isCalendarViewMode(raw) ? raw : 'agenda';
  } catch {
    return 'agenda';
  }
}

export function writeCalendarViewMode(mode: CalendarViewMode): void {
  try {
    localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function parseIsoDateParts(isoDate: string): [number, number, number] {
  return [Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)), Number(isoDate.slice(8, 10))];
}

/** 0 = Luni .. 6 = Duminică */
export function isoWeekdayIndex(isoDate: string): number {
  const [y, m, d] = parseIsoDateParts(isoDate);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return (utcDay + 6) % 7;
}

export function shiftMonthIso(isoDate: string, deltaMonths: number): string {
  const [y, m, d] = parseIsoDateParts(isoDate);
  const targetZeroMonth = y * 12 + (m - 1) + deltaMonths;
  const targetYear = Math.floor(targetZeroMonth / 12);
  const targetMonth = (((targetZeroMonth % 12) + 12) % 12) + 1;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(d, maxDay);
  return `${pad4(targetYear)}-${pad2(targetMonth)}-${pad2(clampedDay)}`;
}

export function collectOccurrencesInRange(
  appointments: readonly AppointmentRecord[],
  clientsById: ReadonlyMap<string, ClientRecord>,
  rangeStart: string,
  rangeEnd: string,
): ExpandedOccurrence[] {
  if (compareIsoDate(rangeStart, rangeEnd) > 0) return [];
  const results: ExpandedOccurrence[] = [];

  for (const appt of appointments) {
    if (appt.deletedHlc !== null) continue;
    const client = clientsById.get(appt.data.clientId);
    if (!client || client.deletedHlc !== null) continue;
    const expanded = expandAppointmentOccurrences(appt.id, appt.data, rangeStart, rangeEnd);
    for (const occ of expanded) {
      results.push(occ);
    }
  }

  results.sort(
    (a, b) =>
      compareIsoDate(a.effectiveDate, b.effectiveDate) ||
      a.startTime.localeCompare(b.startTime) ||
      compareIsoDate(a.originalDate, b.originalDate),
  );

  return results;
}

export function groupOccurrencesByDate(
  occurrences: readonly ExpandedOccurrence[],
): Map<string, ExpandedOccurrence[]> {
  const map = new Map<string, ExpandedOccurrence[]>();
  for (const occ of occurrences) {
    const bucket = map.get(occ.effectiveDate);
    if (bucket) {
      bucket.push(occ);
    } else {
      map.set(occ.effectiveDate, [occ]);
    }
  }
  return map;
}

export function formatRomanianDayHeading(isoDate: string, todayIso?: string): string {
  const [year, month, day] = parseIsoDateParts(isoDate);
  const weekday = t.calendar.weekdays[isoWeekdayIndex(isoDate)] ?? '';
  const monthName = (t.calendar.months[month - 1] ?? '').toLowerCase();
  const todayYear = todayIso ? parseIsoDateParts(todayIso)[0] : year;
  if (year !== todayYear) {
    return `${weekday}, ${day} ${monthName} ${year}`;
  }
  return `${weekday}, ${day} ${monthName}`;
}

export function formatRomanianMonthYear(year: number, month: number): string {
  const monthName = t.calendar.months[month - 1] ?? '';
  return `${monthName} ${year}`;
}

export function formatWeekRange(startIso: string, endIso: string): string {
  const [sy, sm, sd] = parseIsoDateParts(startIso);
  const [ey, em, ed] = parseIsoDateParts(endIso);
  const sMonth = MONTHS_SHORT_RO[sm - 1] ?? '';
  const eMonth = MONTHS_SHORT_RO[em - 1] ?? '';

  if (sy === ey && sm === em) {
    return `${sd}–${ed} ${eMonth} ${ey}`;
  }
  if (sy === ey) {
    return `${sd} ${sMonth}–${ed} ${eMonth} ${ey}`;
  }
  return `${sd} ${sMonth} ${sy}–${ed} ${eMonth} ${ey}`;
}

export function formatClientDisplay(client: ClientRecord | undefined): string {
  if (!client) return '—';
  if (client.data.numberProvisional) {
    return `${client.data.code} (${t.library.provisional})`;
  }
  return formatClientLabel(client.data.number, client.data.code);
}

/** Only for in-app appointment labels. Exports keep their anonymous identifiers. */
export function formatAppointmentClient(client: ClientRecord): string {
  return [client.data.displayName?.trim(), formatClientDisplay(client)].filter(Boolean).join(' · ');
}
