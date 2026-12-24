import {
  CalendarCommand,
  CalendarReply,
  DEFAULT_APPOINTMENT_TZ,
  IsoDateSchema,
  zonedDateTimeToUtc,
  type CalendarAction,
} from '@terafolio/shared';
import { z } from 'zod';
import {
  ProviderError,
  type GoogleCommand,
  type GoogleConfig,
  type ProviderResponse,
} from './provider.js';

const oauth = 'https://oauth2.googleapis.com/';
const calendars = 'https://www.googleapis.com/calendar/v3/calendars';
const calendarList = 'https://www.googleapis.com/calendar/v3/users/me/calendarList/';
const scope = 'https://www.googleapis.com/auth/calendar.app.created';
const day = 86_400_000;
const pageSize = 250;
const secondary = /^[a-zA-Z0-9._-]+@group\.calendar\.google\.com$/;
// A single strong ETag. In particular never forward a wildcard or a list.
const version = /^"[a-zA-Z0-9._~-]{1,254}"$/;
// Google's custom event ids use lower-case base32hex. Only our namespace is writable.
const prefix = 'tf01';
const managed = /^tf01([0-9a-f]{32})$/;
const times = 'id,etag,start(date,dateTime),end(date,dateTime)';
const printable = z
  .string()
  .max(4096)
  .regex(/^[!-~]+$/);
const token = z.object({
  access_token: printable,
  token_type: z.literal('Bearer'),
  scope: z.literal(scope),
  refresh_token: printable.min(10).optional(),
});
const point = z.union([
  z.object({ dateTime: z.string().datetime({ offset: true }) }),
  z.object({ date: IsoDateSchema }),
]);
const interval = z.object({ start: point, end: point });
const item = z.object({
  id: z.string().min(1).max(1024),
  etag: z.string().optional(),
  status: z.enum(['cancelled', 'confirmed', 'tentative']).optional(),
  transparency: z.enum(['opaque', 'transparent']).optional(),
});
const page = z.object({
  nextPageToken: printable.optional(),
  items: z.array(z.unknown()).max(pageSize),
});

function validate(input: GoogleCommand, config: GoogleConfig): GoogleCommand {
  const parsed = CalendarCommand.safeParse(input);
  if (!parsed.success || parsed.data.provider !== 'google') throw new ProviderError('invalid');
  const cmd = parsed.data;
  if (
    !printable.safeParse(config.clientId).success ||
    !printable.safeParse(config.clientSecret).success
  )
    throw new ProviderError('invalid');
  if (cmd.op === 'connect') {
    const url = URL.parse(config.redirectUri);
    if (
      !url ||
      (cmd.previousCalendar !== undefined && !secondary.test(cmd.previousCalendar)) ||
      config.redirectUri !== url.origin + '/calendar/google' ||
      !(
        url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      ) ||
      !printable.safeParse(cmd.code).success
    )
      throw new ProviderError('invalid');
    return cmd;
  }
  if (!printable.safeParse(cmd.refreshToken).success) throw new ProviderError('invalid');
  if (cmd.op === 'disconnect') return cmd;
  if (!secondary.test(cmd.calendar)) throw new ProviderError('invalid');
  const a = cmd.action;
  if (a.op !== 'list' && a.etag !== null && !version.test(a.etag))
    throw new ProviderError('invalid');
  if (a.op === 'delete') return cmd;
  const [start, end, limit] =
    a.op === 'list' ? ([a.from, a.to, 366 * day] as const) : ([a.start, a.end, day] as const);
  const span = Date.parse(end) - Date.parse(start);
  if (!(span > 0 && span <= limit)) throw new ProviderError('invalid');
  return cmd;
}

// Bound both the advertised size and the decompressed bytes, even without Content-Length.
async function readJson(response: Response, max: number): Promise<unknown> {
  if (Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel();
    throw new ProviderError('limit');
  }
  if (!response.body) throw new ProviderError('unavailable');
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) {
        await reader.cancel();
        throw new ProviderError('limit');
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(parts, bytes).toString('utf8'));
}

async function request(
  url: string,
  init: RequestInit,
  max = 16384,
  optionalMetadata = false,
): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (response.status === 403) {
    const failure = z
      .object({ error: z.object({ errors: z.array(z.object({ reason: z.string() })) }) })
      .safeParse(await readJson(response, 16384).catch(() => null));
    if (
      failure.success &&
      failure.data.error.errors.some(({ reason }) =>
        /^(?:userRateLimitExceeded|rateLimitExceeded|quotaExceeded|dailyLimitExceeded)$/.test(
          reason,
        ),
      )
    )
      throw new ProviderError('limit');
    // Narrow grants may not expose primary calendar metadata. This is safe
    // only for the two optional, read-only ownership probes at reconnect.
    if (optionalMetadata && init.method === 'GET') return null;
    throw new ProviderError('auth');
  }
  if (!response.ok || !max) {
    await response.body?.cancel();
    if (response.ok) return;
    if (optionalMetadata && init.method === 'GET' && [400, 404, 410].includes(response.status))
      return null;
    switch (response.status) {
      case 400:
        throw new ProviderError(url.startsWith(oauth) ? 'auth' : 'invalid');
      case 401:
        throw new ProviderError('auth');
      case 404:
      case 410:
        throw new ProviderError('missing');
      case 409:
      case 412:
        throw new ProviderError('conflict');
      case 413:
      case 429:
        throw new ProviderError('limit');
      default:
        throw new ProviderError('unavailable');
    }
  }
  return readJson(response, max);
}

// Google's "owner" ACL confers manager access to potentially several people.
// Compare the actual secondary data owner with the authenticated primary ID.
// Keep both transient, and never request an additional OAuth scope to get them.
async function canReuse(calendar: string, headers: HeadersInit, signal: AbortSignal) {
  const init = { method: 'GET', headers, signal };
  const email = z.string().max(254).email();
  const entry = z
    .object({
      id: z.literal(calendar),
      accessRole: z.literal('owner'),
      dataOwner: email,
      primary: z.literal(false).optional(),
      deleted: z.literal(false).optional(),
    })
    .safeParse(
      await request(
        calendarList +
          encodeURIComponent(calendar) +
          '?fields=id,accessRole,dataOwner,primary,deleted',
        init,
        4096,
        true,
      ),
    );
  if (!entry.success) return false;
  const primary = z
    .object({ id: email })
    .safeParse(await request(calendars + '/primary?fields=id', init, 4096, true));
  return primary.success && primary.data.id === entry.data.dataOwner;
}

function form(signal: AbortSignal, fields: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
  };
}

function instant(value: z.infer<typeof point>) {
  // All-day dates use an exclusive end at local midnight, even across a DST change.
  return (
    'dateTime' in value ? new Date(value.dateTime) : zonedDateTimeToUtc(value.date, '00:00')
  ).toISOString();
}
function readTime(raw: unknown) {
  const parsed = interval.parse(raw);
  const start = instant(parsed.start),
    end = instant(parsed.end);
  if (start >= end) throw new ProviderError('unavailable');
  return { start, end };
}
function readManaged(raw: unknown, key: string) {
  const event = item.parse(raw);
  if (
    event.id !== prefix + key ||
    event.status === 'cancelled' ||
    !event.etag ||
    !version.test(event.etag)
  )
    throw new ProviderError('unavailable');
  return { key, etag: event.etag, ...readTime(raw) };
}

// Private visibility and sendUpdates=none do not prevent guests from seeing
// the event. Only mutate the calendar's own, unshared copy. A one-attendee
// projection is sufficient, provided an omitted list also blocks the write.
async function checkGuests(
  url: string,
  id: string,
  etag: string,
  headers: HeadersInit,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({
    fields: 'id,etag,status,organizer(self),attendees(responseStatus),attendeesOmitted',
    maxAttendees: '1',
  });
  const current = await request(url + '?' + query, { method: 'GET', headers, signal }, 4096);
  const permission = z.object({
    id: z.literal(id),
    etag: z.literal(etag),
    status: z.enum(['confirmed', 'tentative']),
    organizer: z.object({ self: z.literal(true) }),
    attendeesOmitted: z.literal(false).optional(),
    attendees: z.array(z.unknown()).max(0).optional(),
  });
  if (!permission.safeParse(current).success) throw new ProviderError('conflict');
}

async function list(
  url: string,
  init: RequestInit,
  action: Extract<CalendarAction, { op: 'list' }>,
) {
  const data: Extract<ProviderResponse, { kind: 'list' }> = { kind: 'list', events: [], busy: [] };
  const query = new URLSearchParams({
    fields: 'nextPageToken,items(' + times + ',status,transparency)',
    timeMin: action.from,
    timeMax: action.to,
    timeZone: DEFAULT_APPOINTMENT_TZ,
    singleEvents: 'true',
    showDeleted: 'false',
    maxResults: String(pageSize),
  });
  const seen = new Set<string>();
  const tokens = new Set<string>();
  // Never treat a partial listing as an authoritative set of missing events.
  for (let i = 0; i < 16; i++) {
    const result = page.parse(await request(url + '?' + query, init, 512 * 1024));
    for (const raw of result.items) {
      const event = item.parse(raw);
      if (event.status === 'cancelled') continue;
      const key = managed.exec(event.id)?.[1];
      if (key) {
        if (seen.has(key)) throw new ProviderError('conflict');
        seen.add(key);
        data.events.push(readManaged(raw, key));
      } else if (event.transparency !== 'transparent') {
        data.busy.push(readTime(raw));
      }
      if (data.events.length > 1500 || data.busy.length > 1500) throw new ProviderError('limit');
    }
    if (!result.nextPageToken) return data;
    if (tokens.has(result.nextPageToken)) break;
    tokens.add(result.nextPageToken);
    query.set('pageToken', result.nextPageToken);
  }
  throw new ProviderError('limit');
}

async function run(input: GoogleCommand, config: GoogleConfig): Promise<ProviderResponse> {
  const cmd = validate(input, config);
  // One deadline for the whole command, including refresh, pagination and body reads.
  const signal = AbortSignal.timeout(15000);
  if (cmd.op === 'disconnect') {
    await request(oauth + 'revoke', form(signal, { token: cmd.refreshToken }), 0);
    return { kind: 'disconnected' };
  }
  const credentials = { client_id: config.clientId, client_secret: config.clientSecret };
  const auth =
    cmd.op === 'connect'
      ? form(signal, {
          ...credentials,
          grant_type: 'authorization_code',
          code: cmd.code,
          code_verifier: cmd.verifier,
          redirect_uri: config.redirectUri,
        })
      : form(signal, {
          ...credentials,
          grant_type: 'refresh_token',
          refresh_token: cmd.refreshToken,
        });
  const grant = token.safeParse(await request(oauth + 'token', auth));
  if (!grant.success) throw new ProviderError('auth');
  const headers = { Authorization: 'Bearer ' + grant.data.access_token };
  const json = { ...headers, 'Content-Type': 'application/json' };
  if (cmd.op === 'connect') {
    if (!grant.data.refresh_token) throw new ProviderError('auth');
    if (cmd.previousCalendar && (await canReuse(cmd.previousCalendar, headers, signal)))
      return {
        kind: 'connected',
        calendar: cmd.previousCalendar,
        refreshToken: grant.data.refresh_token,
      };
    const created = await request(calendars + '?fields=id', {
      signal,
      method: 'POST',
      headers: json,
      body: JSON.stringify({ summary: 'Terafolio', timeZone: DEFAULT_APPOINTMENT_TZ }),
    });
    const { id } = z.object({ id: z.string().max(512).regex(secondary) }).parse(created);
    return { kind: 'connected', calendar: id, refreshToken: grant.data.refresh_token };
  }
  const { action } = cmd;
  const events = calendars + '/' + encodeURIComponent(cmd.calendar) + '/events';
  if (action.op === 'list') return list(events, { signal, headers, method: 'GET' }, action);
  const id = prefix + action.key;
  const event = events + '/' + id;
  // Keep If-Match on the mutation itself in case somebody adds guests
  // between the check and the PATCH or DELETE.
  if (action.etag !== null) await checkGuests(event, id, action.etag, headers, signal);
  if (action.op === 'delete') {
    await request(
      event + '?sendUpdates=none',
      { signal, method: 'DELETE', headers: { ...headers, 'If-Match': action.etag } },
      0,
    );
    return { kind: 'deleted' };
  }
  // Inserts are conditional on the supplied ID. PATCH keeps unrelated provider fields intact.
  const create = action.etag === null;
  const query = new URLSearchParams({ fields: times, sendUpdates: 'none' });
  const result = await request((create ? events : event) + '?' + query, {
    signal,
    method: create ? 'POST' : 'PATCH',
    headers: action.etag ? { ...json, 'If-Match': action.etag } : json,
    body: JSON.stringify({
      ...(create ? { id } : {}),
      summary: 'Ședință · ' + action.clientCode,
      visibility: 'private',
      start: { dateTime: action.start },
      end: { dateTime: action.end },
    }),
  });
  return { kind: 'put', event: readManaged(result, action.key) };
}

export async function googleCalendar(
  cmd: GoogleCommand,
  config: GoogleConfig,
): Promise<ProviderResponse> {
  try {
    return CalendarReply.parse(await run(cmd, config));
  } catch (error) {
    // Neither OAuth responses, credentials, calendar IDs nor transport exceptions may escape.
    if (error instanceof ProviderError) throw error;
    throw new ProviderError('unavailable');
  }
}
