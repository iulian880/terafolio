import {
  addDaysIso,
  addMinutesToLocalTime,
  DEFAULT_APPOINTMENT_TZ,
  IsoDateSchema,
  LocalTimeSchema,
} from '@terafolio/shared';

// Keep only occupied intervals, in local calendar time. Never load remote URLs or
// retain imported summaries, locations, identifiers, guests, or descriptions.
export type BusyWindow = { start: string; end: string };
const local = new Intl.DateTimeFormat('sv-SE', {
  timeZone: DEFAULT_APPOINTMENT_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function readTime(line: string | undefined) {
  if (!line) return;
  const [field, raw, extra] = line.split(':', 3);
  if (!raw || !field || extra !== undefined) return;
  const zone = /;TZID="?([^";]+)"?/i.exec(field)?.[1];
  if (zone && zone !== DEFAULT_APPOINTMENT_TZ && zone !== 'UTC') return;
  const parsed = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})([0-5]\d)(Z)?)?$/.exec(raw);
  if (!parsed) return;
  const [, y, m, d, h, min, s, utc] = parsed;
  const date = y + '-' + m + '-' + d;
  if (!IsoDateSchema.safeParse(date).success || date < '0100-01-01' || date > '9999-12-29') return;
  if (!h) return { value: date + 'T00:00:00', allDay: true };
  if (!LocalTimeSchema.safeParse(h + ':' + min).success) return;
  const stamp = date + 'T' + h + ':' + min + ':' + s;
  return {
    value: utc || zone === 'UTC' ? local.format(new Date(stamp + 'Z')).replace(' ', 'T') : stamp,
    allDay: false,
  };
}

export function readBusyCalendar(raw: string) {
  if (
    raw.length > 2_000_000 ||
    !/^BEGIN:VCALENDAR\r?$/im.test(raw) ||
    !/^END:VCALENDAR\r?$/im.test(raw)
  )
    throw Error('calendar');
  const intervals: BusyWindow[] = [];
  let skipped = 0;
  const events = raw.replace(/\r?\n[ \t]/g, '').split(/^BEGIN:VEVENT\r?$/im);
  if (events.length > 10_001) throw Error('calendar');
  for (const block of events.slice(1)) {
    if (!/^END:VEVENT\r?$/im.test(block)) throw Error('calendar');
    const body = block.split(/^END:VEVENT\r?$/im, 1)[0] ?? '';
    if (/^(?:STATUS:CANCELLED|TRANSP:TRANSPARENT)\r?$/im.test(body)) continue;
    if (/^(?:RRULE|RDATE|EXRULE|DURATION)[:;]/im.test(body)) {
      skipped++;
      continue;
    }
    const start = readTime(/^DTSTART(?:;[^:\r\n]+)?:[^\r\n]+/im.exec(body)?.[0]);
    const endLine = /^DTEND(?:;[^:\r\n]+)?:[^\r\n]+/im.exec(body)?.[0];
    const end =
      readTime(endLine)?.value ??
      (!endLine && start?.allDay ? addDaysIso(start.value.slice(0, 10), 1) + 'T00:00:00' : null);
    if (!start || !end || end <= start.value) {
      skipped++;
      continue;
    }
    intervals.push({ start: start.value, end });
  }
  return { intervals, skipped };
}

export function withoutExternalConflicts(
  slots: string[],
  date: string,
  duration: number,
  pause: number,
  events: BusyWindow[],
) {
  if (!slots.length || !events.length) return slots;
  const from = addDaysIso(date, -1),
    to = addDaysIso(date, 2);
  const near = events.filter((event) => event.end > from && event.start < to);
  return slots.filter((time) => {
    const before = addMinutesToLocalTime(date, time, -pause);
    const after = addMinutesToLocalTime(date, time, duration + pause);
    const start = before.endDate + 'T' + before.endTime + ':00';
    const end = after.endDate + 'T' + after.endTime + ':00';
    return !near.some((event) => event.start < end && event.end > start);
  });
}
