import { addDaysIso, DEFAULT_APPOINTMENT_TZ, zonedDateTimeToUtc } from '@terafolio/shared';
import { ProviderError } from './provider.js';

export type Interval = { start: string; end: string };
export const resourceName = (key: string) => 'terafolio-' + key + '.ics';
const uid = (key: string) => 'terafolio-' + key + '@terafolio.local';
export const stamp = (instant: string) => instant.slice(0, 19).replace(/[-:]/g, '') + 'Z';

/** Only the requested short code is included in the otherwise fixed title. */
export function writeEvent(event: Interval & { key: string; clientCode: string }) {
  const code = event.clientCode.replace(/[\\,;]/g, (char) => '\\' + char);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Terafolio//Calendar//RO',
    'BEGIN:VEVENT',
    'UID:' + uid(event.key),
    'DTSTAMP:' + stamp(new Date().toISOString()),
    'DTSTART:' + stamp(event.start),
    'DTEND:' + stamp(event.end),
    'SUMMARY:Ședință · ' + code,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

// Only known time zones can reach the shared time-zone formatter cache.
const zones = new Set([
  ...Intl.supportedValuesOf('timeZone'),
  'UTC',
  'Etc/UTC',
  DEFAULT_APPOINTMENT_TZ,
]);
function time(value: string, params: string) {
  const dateOnly = /^\d{8}$/.test(value);
  if (!dateOnly && !/^\d{8}T(?:[01]\d|2[0-3])[0-5]\d[0-5]\dZ?$/.test(value)) return;
  const date = value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6, 8);
  if (date < '0100-01-01' || date > '9999-12-29') return;
  const day = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== date) return;
  const zone = value.endsWith('Z')
    ? 'UTC'
    : (/;TZID="?([^";]+)"?/i.exec(params)?.[1] ?? DEFAULT_APPOINTMENT_TZ);
  if (!zones.has(zone)) return;
  const hhmm = dateOnly ? '00:00' : value.slice(9, 11) + ':' + value.slice(11, 13);
  const seconds = dateOnly ? '00' : value.slice(13, 15);
  const iso =
    zone === 'UTC'
      ? date + 'T' + hhmm + ':' + seconds + '.000Z'
      : new Date(
          zonedDateTimeToUtc(date, hhmm, zone).getTime() + Number(seconds) * 1000,
        ).toISOString();
  return { date, iso, dateOnly, zone };
}

function duration(value: string) {
  const match = /^P(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,5})M)?(?:(\d{1,5})S)?)?$/.exec(value);
  if (!match) return 0;
  return (
    (((Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0)) * 60 + Number(match[3] ?? 0)) * 60 +
      Number(match[4] ?? 0)) *
    1000
  );
}

type EventFields = {
  start?: ReturnType<typeof time>;
  end?: ReturnType<typeof time>;
  duration?: number;
  key?: string;
  recurring?: boolean;
  cancelled?: boolean;
  transparent?: boolean;
  protected?: boolean;
};

function bounds(fields: EventFields): Interval | undefined {
  const start = fields.start;
  if (!start) return;
  let end = fields.end?.iso;
  if (!end && fields.duration)
    end = new Date(Date.parse(start.iso) + fields.duration).toISOString();
  if (!end && start.dateOnly)
    end = zonedDateTimeToUtc(addDaysIso(start.date, 1), '00:00', start.zone).toISOString();
  if (!end || end <= start.iso) return;
  return { start: start.iso, end };
}

/** Parse just direct VEVENT properties. VALARM, VTIMEZONE, summaries and
 * descriptions must not be interpreted as event times or returned to the client. */
export function readEvents(body: string) {
  if (body.length > 500_000) throw new ProviderError('limit');
  const events: EventFields[] = [];
  const stack: string[] = [];
  let event: EventFields | undefined;
  let calendars = 0;
  let fields = new Set<string>();
  const reject = () => {
    throw new ProviderError('unavailable');
  };
  for (const line of body.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 1) reject();
    const params = line.slice(0, colon);
    const name = params.split(';', 1)[0]?.toUpperCase() ?? '';
    const value = line.slice(colon + 1);
    if (name === 'BEGIN') {
      const component = value.toUpperCase();
      if (stack.length === 0 && (component !== 'VCALENDAR' || ++calendars !== 1)) reject();
      if (stack.length >= 8) reject();
      if (component === 'VEVENT') {
        if (stack.length !== 1) reject();
        event = {};
        fields = new Set();
      } else if (event) event.protected = true;
      stack.push(component);
      continue;
    }
    if (name === 'END') {
      const component = stack.pop();
      if (component !== value.toUpperCase()) reject();
      if (component === 'VEVENT' && event) {
        events.push(event);
        if (events.length > 1500) throw new ProviderError('limit');
        event = undefined;
      }
      continue;
    }
    if (!event || stack.length !== 2) continue;
    if (['UID', 'DTSTART', 'DTEND', 'DURATION', 'STATUS', 'TRANSP'].includes(name)) {
      if (fields.has(name)) reject();
      fields.add(name);
    }
    switch (name) {
      case 'UID':
        event.key = /^terafolio-([0-9a-f]{32})@terafolio\.local$/.exec(value)?.[1];
        break;
      case 'DTSTART':
        event.start = time(value, params);
        break;
      case 'DTEND':
        event.end = time(value, params);
        break;
      case 'DURATION':
        event.duration = duration(value);
        break;
      case 'STATUS':
        event.cancelled = value.toUpperCase() === 'CANCELLED';
        break;
      case 'TRANSP':
        event.transparent = value.toUpperCase() === 'TRANSPARENT';
        break;
      case 'RRULE':
      case 'RDATE':
      case 'RECURRENCE-ID':
      case 'EXRULE':
      case 'EXDATE':
        event.recurring = true;
        break;
      case 'ATTENDEE':
      case 'ORGANIZER':
      case 'ATTACH':
      case 'DESCRIPTION':
      case 'LOCATION':
      case 'URL':
        event.protected = true;
    }
  }
  if (stack.length !== 0 || calendars !== 1) reject();
  return events.map((item) => ({
    interval: bounds(item),
    key: item.key,
    cancelled: item.cancelled,
    busy: !item.cancelled && !item.transparent,
    manageable: events.length === 1 && !item.recurring && !item.start?.dateOnly,
    protected: item.protected,
  }));
}
