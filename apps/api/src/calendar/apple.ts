import { randomUUID } from 'node:crypto';
import { CalendarCommand, type CalendarAction, type CalendarEvent } from '@terafolio/shared';
import { ProviderError, type AppleCommand, type ProviderResponse } from './provider.js';
import {
  appleTransport,
  appleUrl,
  CAL,
  field,
  multistatus,
  namespaces,
  ROOT,
  type AppleTransport,
  type DavEntry,
} from './apple-dav.js';
import { readEvents, resourceName, stamp, writeEvent, type Interval } from './apple-ics.js';

const calendarId = /^[A-Za-z0-9][A-Za-z0-9_.@-]{0,255}$/;
// Strong single entity tags only. Never accept a wildcard or a list of versions.
const strongTag = /^"[\x21\x23-\x7e]{1,254}"$/;
const propfind = (names: string) =>
  `<D:propfind ${namespaces}><D:prop>${names}</D:prop></D:propfind>`;
const calendarProperties = propfind('<D:resourcetype/><D:displayname/><D:owner/>');
const createCalendar = `<C:mkcalendar ${namespaces}><D:set><D:prop><D:displayname>Terafolio</D:displayname></D:prop></D:set></C:mkcalendar>`;

function validate(cmd: AppleCommand) {
  if (
    !CalendarCommand.safeParse(cmd).success ||
    cmd.provider !== 'apple' ||
    cmd.email.includes(':')
  )
    throw new ProviderError('invalid');
  if (cmd.op !== 'sync') return;
  const action = cmd.action;
  if (!calendarId.test(cmd.calendar)) throw new ProviderError('invalid');
  if (action.op !== 'list' && action.etag !== null && !strongTag.test(action.etag))
    throw new ProviderError('invalid');
  if (action.op === 'delete') return;
  const span =
    action.op === 'list'
      ? Date.parse(action.to) - Date.parse(action.from)
      : Date.parse(action.end) - Date.parse(action.start);
  if (!(span > 0 && span <= (action.op === 'list' ? 366 : 1) * 86_400_000))
    throw new ProviderError('invalid');
  if (
    action.op === 'put' &&
    (!action.start.endsWith('.000Z') ||
      !action.end.endsWith('.000Z') ||
      !action.clientCode.trim() ||
      action.clientCode.length > 4 ||
      /\p{Cc}/u.test(action.clientCode))
  )
    throw new ProviderError('invalid');
}

async function discover(request: AppleTransport) {
  const who = await request(appleUrl(ROOT), 'PROPFIND', {
    depth: 0,
    body: propfind('<D:current-user-principal/>'),
  });
  const principalProp = field(multistatus(who.body)[0]?.properties ?? [], 'current-user-principal');
  const principal = appleUrl(
    field(principalProp?.children ?? [], 'href')?.text.trim() ?? '',
    who.url.href,
  );
  const account = /^\/(\d{1,24})\/principal\/?$/.exec(principal.pathname)?.[1];
  if (!account) throw new ProviderError('unavailable');
  const reply = await request(principal, 'PROPFIND', {
    depth: 0,
    body: propfind('<C:calendar-home-set/>'),
  });
  const homeProp = field(multistatus(reply.body)[0]?.properties ?? [], 'calendar-home-set', CAL);
  const home = appleUrl(field(homeProp?.children ?? [], 'href')?.text.trim() ?? '', reply.url.href);
  if (home.pathname.replace(/\/$/, '') !== '/' + account + '/calendars')
    throw new ProviderError('invalid');
  home.pathname = '/' + account + '/calendars/';
  return { principal, home };
}

function dedicatedCalendar(entry: DavEntry, home: URL, principal: URL) {
  const type = field(entry.properties, 'resourcetype')?.children ?? [];
  if (
    !field(type, 'calendar', CAL) ||
    field(entry.properties, 'displayname')?.text.trim() !== 'Terafolio'
  )
    return;
  if (
    type.some((node) => ['shared', 'shared-owner', 'subscribed', 'published'].includes(node.name))
  )
    throw new ProviderError('conflict');
  const owner = field(entry.properties, 'owner');
  if (owner) {
    const ref = appleUrl(field(owner.children, 'href')?.text.trim() ?? '', home.href);
    if (ref.pathname.replace(/\/$/, '') !== principal.pathname.replace(/\/$/, ''))
      throw new ProviderError('conflict');
  }
  const href = appleUrl(entry.href, home.href);
  if (!href.pathname.startsWith(home.pathname)) throw new ProviderError('invalid');
  const id = href.pathname.slice(home.pathname.length).replace(/\/$/, '');
  if (!calendarId.test(id)) throw new ProviderError('invalid');
  return id;
}

async function connect(
  request: AppleTransport,
  home: URL,
  principal: URL,
): Promise<ProviderResponse> {
  // Depth 1 reads only collection metadata, never other calendars' events.
  const result = await request(home, 'PROPFIND', { depth: 1, body: calendarProperties });
  const entries = multistatus(result.body);
  // Depth 1 must at least return the home collection. A partial failure is
  // not proof that the dedicated calendar is missing.
  if (!entries.length || entries.some((entry) => !entry.properties.length))
    throw new ProviderError('unavailable');
  const matches = entries.flatMap((entry) => dedicatedCalendar(entry, home, principal) ?? []);
  if (matches.length > 1) throw new ProviderError('conflict');
  if (matches[0]) return { kind: 'connected', calendar: matches[0] };
  const calendar = randomUUID().toUpperCase();
  await request(appleUrl(calendar + '/', home.href), 'MKCALENDAR', {
    body: createCalendar,
    etag: null,
  });
  return { kind: 'connected', calendar };
}

// Ask CalDAV for occurrence times and identity, never SUMMARY or free text.
// The provider expands recurrences, so unmanaged events need no local RRULE engine.
const props = [
  'UID',
  'DTSTART',
  'DTEND',
  'DURATION',
  'STATUS',
  'TRANSP',
  'RECURRENCE-ID',
  'RRULE',
  'RDATE',
  'EXDATE',
]
  .map((name) => `<C:prop name="${name}"/>`)
  .join('');
const protectedProps = ['ATTENDEE', 'ORGANIZER', 'ATTACH', 'DESCRIPTION', 'LOCATION', 'URL']
  .map((name) => `<C:prop name="${name}" novalue="yes"/>`)
  .join('');
function calendarData(range?: string) {
  return `<D:prop><D:getetag/><C:calendar-data><C:comp name="VCALENDAR"><C:comp name="VEVENT">${props}${range ? '' : protectedProps}</C:comp></C:comp>${range ? `<C:expand ${range}/>` : ''}</C:calendar-data></D:prop>`;
}

function readResource(entry: DavEntry, calendar: URL) {
  // Never reuse a response href for a write. Cross-partition URLs are common
  // in iCloud responses, but the account, collection and resource must match.
  const href = appleUrl(entry.href, calendar.href);
  if (!href.pathname.startsWith(calendar.pathname)) throw new ProviderError('invalid');
  const name = href.pathname.slice(calendar.pathname.length);
  const etag = field(entry.properties, 'getetag')?.text.trim();
  const data = field(entry.properties, 'calendar-data', CAL)?.text.trim();
  if (!data) throw new ProviderError('unavailable');
  return { name, etag, items: readEvents(data) };
}

async function list(
  request: AppleTransport,
  calendar: URL,
  action: Extract<CalendarAction, { op: 'list' }>,
): Promise<ProviderResponse> {
  const range = `start="${stamp(action.from)}" end="${stamp(action.to)}"`;
  const body = `<C:calendar-query ${namespaces}>${calendarData(range)}<C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range ${range}/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>`;
  const reply = await request(calendar, 'REPORT', { depth: 1, body });
  const events: CalendarEvent[] = [];
  const busy: Interval[] = [];
  const seen = new Set<string>();
  for (const entry of multistatus(reply.body)) {
    const { name, items, etag } = readResource(entry, calendar);
    for (const { key, manageable, interval, cancelled, busy: occupied } of items) {
      if (cancelled) continue;
      if (manageable && key) {
        if (
          name !== resourceName(key) ||
          !interval ||
          !etag ||
          !strongTag.test(etag) ||
          seen.has(key)
        )
          throw new ProviderError('conflict');
        seen.add(key);
        if (interval.end > action.from && interval.start < action.to)
          events.push({ key, etag, ...interval });
      } else if (occupied && interval && interval.end > action.from && interval.start < action.to) {
        busy.push(interval);
      }
      if (events.length > 1500 || busy.length > 1500) throw new ProviderError('limit');
    }
  }
  return { kind: 'list', events, busy };
}

/** Before modifying a resource, prove both its managed UID and the specific
 * version. A guessed path plus an ETag must not overwrite an unrelated event. */
async function readManaged(
  request: AppleTransport,
  calendar: URL,
  key: string,
): Promise<CalendarEvent> {
  const path = calendar.pathname + resourceName(key);
  const body = `<C:calendar-multiget ${namespaces}>${calendarData()}<D:href>${path}</D:href></C:calendar-multiget>`;
  const result = await request(calendar, 'REPORT', { depth: 1, body });
  const rows = multistatus(result.body);
  if (!rows[0] || !rows[0].properties.length) throw new ProviderError('missing');
  if (rows.length !== 1) throw new ProviderError('conflict');
  const { name, etag, items } = readResource(rows[0], calendar);
  const event = items[0];
  if (
    name !== resourceName(key) ||
    !etag ||
    !strongTag.test(etag) ||
    !event?.manageable ||
    event.key !== key ||
    event.protected ||
    event.cancelled ||
    !event.interval
  )
    throw new ProviderError('conflict');
  return { key, etag, ...event.interval };
}

async function perform(cmd: AppleCommand): Promise<ProviderResponse> {
  validate(cmd);
  const request = appleTransport(cmd);
  const { home, principal } = await discover(request);
  if (cmd.op === 'connect') return connect(request, home, principal);
  const calendar = appleUrl(cmd.calendar + '/', home.href);
  const metadata = await request(calendar, 'PROPFIND', { depth: 0, body: calendarProperties });
  const rows = multistatus(metadata.body);
  if (rows.length !== 1 || !rows[0] || dedicatedCalendar(rows[0], home, principal) !== cmd.calendar)
    throw new ProviderError('missing');
  const { action } = cmd;
  if (action.op === 'list') return list(request, calendar, action);
  const url = appleUrl(resourceName(action.key), calendar.href);
  if (action.etag !== null) {
    const current = await readManaged(request, calendar, action.key);
    if (current.etag !== action.etag) throw new ProviderError('conflict');
  }
  if (action.op === 'delete') {
    await request(url, 'DELETE', { etag: action.etag });
    return { kind: 'deleted' };
  }
  const reply = await request(url, 'PUT', { body: writeEvent(action), etag: action.etag });
  if (reply.etag && strongTag.test(reply.etag)) {
    return {
      kind: 'put',
      event: { key: action.key, etag: reply.etag, start: action.start, end: action.end },
    };
  }
  // Some servers normalize the new resource and do not send an ETag with PUT.
  const event = await readManaged(request, calendar, action.key);
  if (event.start !== action.start || event.end !== action.end) throw new ProviderError('conflict');
  return { kind: 'put', event };
}

export async function appleCalendar(cmd: AppleCommand): Promise<ProviderResponse> {
  try {
    return await perform(cmd);
  } catch (error) {
    // Transport and parser errors can contain credentials or calendar content.
    throw new ProviderError(error instanceof ProviderError ? error.reason : 'unavailable');
  }
}
