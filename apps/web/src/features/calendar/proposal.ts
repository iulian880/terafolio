import {
  addMinutesToLocalTime,
  DEFAULT_APPOINTMENT_TZ,
  IsoDateSchema,
  LocalTimeSchema,
  zonedDateTimeToUtc,
} from '@terafolio/shared';

export const MAX_PROPOSALS = 6;
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: DEFAULT_APPOINTMENT_TZ,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});

/** Deliberately limited to duration and explicit start times. No free text or record IDs. */
export function readProposal(hash: string, now = new Date()) {
  if (
    hash.length > 120 ||
    !/^#v1\/\d{2,3}\/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(,\d{4}-\d{2}-\d{2}T\d{2}:\d{2}){0,5}$/.test(hash)
  )
    return;
  const [, rawDuration, rawDates] = hash.split('/');
  const duration = Number(rawDuration);
  if (!rawDates || duration < 10 || duration > 240) return;
  const slots = [];
  for (const value of [...new Set(rawDates.split(','))].sort()) {
    const date = value.slice(0, 10),
      time = value.slice(11);
    if (!IsoDateSchema.safeParse(date).success || !LocalTimeSchema.safeParse(time).success) return;
    if (date > '9999-12-29') return;
    const start = zonedDateTimeToUtc(date, time);
    if (start <= now) continue;
    const { endTime, endDate } = addMinutesToLocalTime(date, time, duration);
    // Omit ambiguous durations and nonexistent local times during clock changes.
    const end = zonedDateTimeToUtc(endDate, endTime);
    if (
      clock.format(start) !== time ||
      clock.format(end) !== endTime ||
      end.getTime() - start.getTime() !== duration * 60000
    )
      return;
    slots.push({ value, date, time, endTime, endDate });
  }
  return { duration, slots };
}

export function proposalLink(values: readonly string[], duration: number) {
  const hash = '#v1/' + duration + '/' + [...values].sort().join(',');
  if (!values.length || readProposal(hash)?.slots.length !== values.length) return '';
  return window.location.origin + '/calendar/propunere' + hash;
}

/** A tentative hold, not a confirmed appointment. Do not copy any dossier identifiers. */
export function proposedTimeIcs(slot: {
  date: string;
  time: string;
  endDate: string;
  endTime: string;
}) {
  const stamp = (value: Date) => value.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const start = stamp(zonedDateTimeToUtc(slot.date, slot.time));
  const end = stamp(zonedDateTimeToUtc(slot.endDate, slot.endTime));
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Terafolio//Interval//RO',
    'BEGIN:VEVENT',
    'UID:propunere-' + start + '-' + end + '@terafolio.local',
    'DTSTAMP:' + stamp(new Date()),
    'DTSTART:' + start,
    'DTEND:' + end,
    'STATUS:TENTATIVE',
    'SUMMARY:Interval propus',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
