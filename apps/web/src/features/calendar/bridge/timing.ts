import {
  addDaysIso,
  addMinutesToLocalTime,
  DEFAULT_APPOINTMENT_TZ,
  zonedDateTimeToUtc,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import { todayIsoDate } from '../../../local/numbering';
import type { BusyWindow } from '../external-calendar';

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: DEFAULT_APPOINTMENT_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
function wall(ms: number) {
  // Avoid relying on a particular date separator or kind of whitespace in Safari.
  const { year, month, day, hour, minute, second } = Object.fromEntries(
    clock.formatToParts(ms).map(({ type, value }) => [type, value]),
  );
  return year + '-' + month + '-' + day + 'T' + hour + ':' + minute + ':' + second;
}

/** How many days ahead a connected calendar is read. */
export const SYNC_DAYS = 60;

// The shared recurrence converter normalizes a missing spring hour and picks
// the earlier repeated autumn hour. Do not consent to either choice silently.
function uniqueInstant(day: string, time: string) {
  const ms = zonedDateTimeToUtc(day, time).getTime();
  const expected = day + 'T' + time + ':00';
  if (wall(ms) !== expected || wall(ms + 3600000) === expected || wall(ms - 3600000) === expected)
    return;
  return ms;
}
function instant(value: string) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw Error('invalid');
  return time;
}
export function localWindow({ start, end }: BusyWindow): BusyWindow {
  if (start >= end) throw Error('invalid');
  const from = wall(instant(start)),
    to = wall(instant(end));
  // An unrelated busy slot spanning the repeated hour still blocks that hour.
  return from < to
    ? { start: from, end: to }
    : { start: from.slice(0, 14) + '00:00', end: to.slice(0, 14) + '59:59' };
}
export function calendarRange() {
  const first = todayIsoDate();
  return {
    first,
    last: addDaysIso(first, SYNC_DAYS),
    from: zonedDateTimeToUtc(first, '00:00').toISOString(),
    to: zonedDateTimeToUtc(addDaysIso(first, SYNC_DAYS + 1), '00:00').toISOString(),
  };
}
export function exportWindow(
  occ: Pick<ExpandedOccurrence, 'effectiveDate' | 'startTime' | 'durationMin'>,
) {
  const { effectiveDate, startTime, durationMin } = occ;
  const { endDate, endTime } = addMinutesToLocalTime(effectiveDate, startTime, durationMin);
  const start = uniqueInstant(effectiveDate, startTime);
  const end = uniqueInstant(endDate, endTime);
  if (start === undefined || end === undefined || end - start !== durationMin * 60000) return;
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}
export function importWindow(event: BusyWindow) {
  const durationMin = (instant(event.end) - instant(event.start)) / 60000;
  if (!Number.isInteger(durationMin) || durationMin < 10 || durationMin > 240) return;
  const start = localWindow(event).start;
  const date = start.slice(0, 10),
    startTime = start.slice(11, 16);
  const roundTrip = exportWindow({ effectiveDate: date, startTime, durationMin });
  if (roundTrip?.start !== event.start || roundTrip.end !== event.end) return;
  return { date, startTime, durationMin };
}
