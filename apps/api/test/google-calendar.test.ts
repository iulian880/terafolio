import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CalendarAction } from '@terafolio/shared';
import { googleCalendar } from '../src/calendar/google.js';
import { type GoogleCommand, ProviderError } from '../src/calendar/provider.js';

const config = {
  clientId: 'test.apps.googleusercontent.com',
  clientSecret: 'synthetic-secret',
  redirectUri: 'https://app.example.test/calendar/google',
};
const calendar = 'synthetic-01@group.calendar.google.com';
const refreshToken = 'synthetic/refresh+token';
const scope = 'https://www.googleapis.com/auth/calendar.app.created';
const auth = { access_token: 'synthetic-access', scope, token_type: 'Bearer' };
const connect = {
  provider: 'google',
  op: 'connect',
  code: 'test/code+123',
  verifier: 'A'.repeat(43),
} as const;
const reconnect = { ...connect, previousCalendar: calendar };
const previous = { id: calendar, accessRole: 'owner', dataOwner: 'owner@example.test' };
const replacement = 'synthetic-02@group.calendar.google.com';
const key = 'f025'.repeat(8);
const id = 'tf01' + key;
const etag = '"1002"';
const start = '2026-03-29T07:00:00.000Z',
  end = '2026-03-29T07:50:00.000Z';
const put = { op: 'put', key, etag: null, start, end, clientCode: 'AX7' } as const;
const range = {
  op: 'list',
  from: '2026-03-21T00:00:00.000Z',
  to: '2026-04-04T00:00:00.000Z',
} as const;
const event = {
  id,
  etag,
  start: { dateTime: '2026-03-29T10:00:00+03:00' },
  end: { dateTime: '2026-03-29T10:50:00+03:00' },
  summary: 'private title',
  description: 'private note',
  attendees: [{ email: 'demo@example.test' }],
};
const privateEvent = { id, etag, status: 'confirmed', organizer: { self: true } };
const command = (action: CalendarAction): GoogleCommand => ({
  provider: 'google',
  op: 'sync',
  calendar,
  refreshToken,
  action,
});
const send = vi.fn<typeof fetch>();
const respond = (body: unknown, status = 200) =>
  send.mockResolvedValueOnce(Response.json(body, { status }));
function request(i: number) {
  const args = send.mock.calls[i];
  if (!args) throw Error('missing request');
  return new Request(...args);
}

beforeEach(() => {
  send.mockReset();
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('exchanges the PKCE code for the narrow grant and creates a dedicated secondary calendar', async () => {
  respond({ ...auth, refresh_token: refreshToken });
  respond({ id: calendar, summary: 'unused metadata' });
  const reply = await googleCalendar(connect, config);
  expect(reply).toEqual({ kind: 'connected', calendar, refreshToken });
  const exchange = request(0);
  expect(exchange.url).toBe('https://oauth2.googleapis.com/token');
  expect(exchange.method).toBe('POST');
  expect(Object.fromEntries(new URLSearchParams(await exchange.text()))).toEqual({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'authorization_code',
    code: connect.code,
    code_verifier: connect.verifier,
    redirect_uri: config.redirectUri,
  });
  const creation = request(1);
  expect(creation.url).toBe('https://www.googleapis.com/calendar/v3/calendars?fields=id');
  expect(creation.method).toBe('POST');
  expect(creation.headers.get('authorization')).toBe('Bearer ' + auth.access_token);
  expect(await creation.json()).toEqual({ summary: 'Terafolio', timeZone: 'Europe/Bucharest' });
  expect(send).toHaveBeenCalledTimes(2);
  for (const [url, options] of send.mock.calls) {
    expect(String(url)).not.toMatch(/synthetic-secret|refresh|access_token|code=/);
    expect(options).toMatchObject({
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  }
});

it('reuses the previous secondary only after confirming the data owner with a narrow grant', async () => {
  respond({ ...auth, refresh_token: refreshToken });
  respond(previous);
  respond({ id: previous.dataOwner });
  expect(await googleCalendar(reconnect, config)).toEqual({
    kind: 'connected',
    calendar,
    refreshToken,
  });
  expect(send).toHaveBeenCalledTimes(3);
  const entry = request(1),
    primary = request(2);
  expect(entry.url).toBe(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList/' +
      encodeURIComponent(calendar) +
      '?fields=id,accessRole,dataOwner,primary,deleted',
  );
  expect(primary.url).toBe('https://www.googleapis.com/calendar/v3/calendars/primary?fields=id');
  for (const probe of [entry, primary]) {
    expect(probe.method).toBe('GET');
    expect(probe.headers.get('authorization')).toBe('Bearer ' + auth.access_token);
    expect(probe.url).not.toContain(previous.dataOwner);
    expect(probe.url).not.toMatch(/events|summary|description|location/);
    expect(probe.redirect).toBe('error');
  }
});

it.each([
  { ...previous, accessRole: 'writer' },
  { ...previous, accessRole: 'reader' },
  { ...previous, primary: true },
  { ...previous, deleted: true },
  { ...previous, id: replacement },
  { id: calendar, accessRole: 'owner' },
])('does not reuse a shared, unverifiable or mismatched calendar', async (entry) => {
  respond({ ...auth, refresh_token: refreshToken });
  respond(entry);
  respond({ id: replacement });
  expect(await googleCalendar(reconnect, config)).toEqual({
    kind: 'connected',
    calendar: replacement,
    refreshToken,
  });
  expect(send).toHaveBeenCalledTimes(3);
  expect(request(2).url).toBe('https://www.googleapis.com/calendar/v3/calendars?fields=id');
  expect(request(2).method).toBe('POST');
});

it('creates an independent calendar if reconnecting a manager who is not the data owner', async () => {
  respond({ ...auth, refresh_token: refreshToken });
  respond(previous);
  respond({ id: 'other@example.test' });
  respond({ id: replacement });
  expect(await googleCalendar(reconnect, config)).toEqual({
    kind: 'connected',
    calendar: replacement,
    refreshToken,
  });
  expect(request(3).method).toBe('POST');
  expect(await request(3).json()).toEqual({ summary: 'Terafolio', timeZone: 'Europe/Bucharest' });
});

it.each([
  [false, 403],
  [false, 404],
  [false, 410],
  [true, 403],
  [true, 404],
] as const)(
  'creates a new secondary when metadata is unavailable (primary=%s, status=%i)',
  async (primary, status) => {
    respond({ ...auth, refresh_token: refreshToken });
    if (primary) respond(previous);
    respond({ error: { errors: [{ reason: 'forbidden' }] } }, status);
    respond({ id: replacement });
    expect(await googleCalendar(reconnect, config)).toEqual({
      kind: 'connected',
      calendar: replacement,
      refreshToken,
    });
    expect(request(primary ? 3 : 2).url).toBe(
      'https://www.googleapis.com/calendar/v3/calendars?fields=id',
    );
  },
);

it.each([
  [401, 'auth'],
  [403, 'limit'],
  [429, 'limit'],
  [503, 'unavailable'],
] as const)(
  'avoids creating duplicates on failed authentication, quotas and outages (%i)',
  async (status, reason) => {
    respond({ ...auth, refresh_token: refreshToken });
    respond(previous);
    respond({ error: { errors: [{ reason: 'quotaExceeded' }] } }, status);
    await expect(googleCalendar(reconnect, config)).rejects.toEqual(new ProviderError(reason));
    expect(send).toHaveBeenCalledTimes(3);
    expect(request(2).method).toBe('GET');
  },
);

it.each([
  auth,
  {
    ...auth,
    scope: scope + ' https://www.googleapis.com/auth/calendar',
    refresh_token: refreshToken,
  },
])('fails closed on absent refresh credentials or expanded grants', async (invalid) => {
  respond(invalid);
  await expect(googleCalendar(connect, config)).rejects.toMatchObject({ reason: 'auth' });
  expect(send).toHaveBeenCalledOnce();
});

it('revokes the grant in a form body, never in the URL or as a calendar deletion', async () => {
  send.mockResolvedValueOnce(new Response(''));
  expect(
    await googleCalendar({ provider: 'google', op: 'disconnect', refreshToken }, config),
  ).toEqual({ kind: 'disconnected' });
  const revoke = request(0);
  expect(revoke.url).toBe('https://oauth2.googleapis.com/revoke');
  expect(revoke.method).toBe('POST');
  expect(new URLSearchParams(await revoke.text()).get('token')).toBe(refreshToken);
  expect(send).toHaveBeenCalledOnce();
});

it('follows pages, returns only opaque managed times and treats other occupied windows as anonymous busy time', async () => {
  respond(auth);
  respond({ items: [], nextPageToken: 'next/one+' });
  respond({
    items: [
      event,
      { ...event, id: 'another', etag: 'foreign' },
      { id: 'off', start: { date: '2026-03-29' }, end: { date: '2026-03-30' } },
      { ...event, id: 'free', transparency: 'transparent' },
      { id: 'tf01' + 'a'.repeat(32), status: 'cancelled' },
    ],
  });
  const result = await googleCalendar(command(range), config);
  expect(result).toEqual({
    kind: 'list',
    events: [{ key, etag, start, end }],
    busy: [
      { start, end },
      { start: '2026-03-28T22:00:00.000Z', end: '2026-03-29T21:00:00.000Z' },
    ],
  });
  const refresh = request(0);
  expect(Object.fromEntries(new URLSearchParams(await refresh.text()))).toEqual({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  const list = new URL(request(2).url);
  expect(list.pathname).toBe('/calendar/v3/calendars/' + encodeURIComponent(calendar) + '/events');
  expect(list.searchParams.get('fields')).not.toMatch(
    /summary|description|location|attendees|clientCode/,
  );
  expect(list.searchParams.get('timeMin')).toBe(range.from);
  expect(list.searchParams.get('timeMax')).toBe(range.to);
  expect(list.searchParams.get('singleEvents')).toBe('true');
  expect(list.searchParams.get('pageToken')).toBe('next/one+');
});

it.each([null, '"prev"'])(
  'writes the short client code only to the event title and conditions modifications on ETag %s',
  async (previous) => {
    respond(auth);
    if (previous) respond({ ...privateEvent, etag: previous });
    respond(event);
    expect(await googleCalendar(command({ ...put, etag: previous }), config)).toEqual({
      kind: 'put',
      event: { key, etag, start, end },
    });
    const write = request(previous ? 2 : 1);
    expect(write.method).toBe(previous ? 'PATCH' : 'POST');
    expect(write.headers.get('if-match')).toBe(previous);
    expect(new URL(write.url).pathname.endsWith(previous ? '/events/' + id : '/events')).toBe(true);
    expect(new URL(write.url).searchParams.get('sendUpdates')).toBe('none');
    expect(write.url).not.toContain('AX7');
    expect(await write.json()).toEqual({
      ...(previous ? {} : { id }),
      summary: 'Ședință · AX7',
      visibility: 'private',
      start: { dateTime: start },
      end: { dateTime: end },
    });
  },
);

it('deletes only the managed event using the supplied version', async () => {
  respond(auth);
  respond({ ...privateEvent, attendees: [], attendeesOmitted: false });
  send.mockResolvedValueOnce(new Response(null, { status: 204 }));
  expect(await googleCalendar(command({ op: 'delete', key, etag }), config)).toEqual({
    kind: 'deleted',
  });
  const removal = request(2);
  expect(removal.method).toBe('DELETE');
  expect(removal.headers.get('if-match')).toBe(etag);
  expect(removal.url.endsWith('/events/' + id + '?sendUpdates=none')).toBe(true);
});

it.each([
  { attendees: [{ responseStatus: 'accepted' }] },
  { attendees: [{ responseStatus: 'declined' }] },
  { attendees: [{}] },
  { attendees: [], attendeesOmitted: true },
  { attendeesOmitted: true },
  { attendees: null },
  { organizer: { self: false } },
  { organizer: undefined },
  { id: 'foreign' },
  { etag: '"other"' },
  { status: 'cancelled' },
])(
  'blocks both writes and deletions if the managed event cannot be confirmed private (%j)',
  async (details) => {
    const actions: CalendarAction[] = [
      { ...put, etag },
      { op: 'delete', key, etag },
    ];
    for (const action of actions) {
      send.mockReset();
      respond(auth);
      respond({ ...privateEvent, ...details });
      await expect(googleCalendar(command(action), config)).rejects.toEqual(
        new ProviderError('conflict'),
      );
      expect(send).toHaveBeenCalledTimes(2);
      const probe = request(1);
      expect(probe.method).toBe('GET');
      expect(probe.body).toBeNull();
      const url = new URL(probe.url);
      expect(url.pathname.endsWith('/events/' + id)).toBe(true);
      expect(url.searchParams.get('fields')).toBe(
        'id,etag,status,organizer(self),attendees(responseStatus),attendeesOmitted',
      );
      expect(url.searchParams.get('maxAttendees')).toBe('1');
      expect(probe.url).not.toMatch(/email|displayName|summary|description|AX7/i);
      expect(probe.headers.get('authorization')).toBe('Bearer ' + auth.access_token);
    }
  },
);

it('does not send the client code or delete the event after a failed guest check', async () => {
  const actions: CalendarAction[] = [
    { ...put, etag },
    { op: 'delete', key, etag },
  ];
  for (const action of actions) {
    send.mockReset();
    respond(auth);
    respond({ error: 'provider error' }, 503);
    await expect(googleCalendar(command(action), config)).rejects.toEqual(
      new ProviderError('unavailable'),
    );
    expect(send).toHaveBeenCalledTimes(2);
    expect(request(1).method).toBe('GET');
  }
});

it('rejects other calendars, unsafe or out-of-range data before contacting the provider', async () => {
  for (const cmd of [
    { ...connect, verifier: 'short' },
    { ...connect, previousCalendar: 'primary' },
    { ...connect, previousCalendar: 'other@example.test' },
    { ...connect, previousCalendar: '../other' },
    { ...command(range), calendar: 'primary' },
    { ...command(range), calendar: 'other@example.test' },
    { ...command(range), calendar: '../primary' },
    command({ ...range, from: range.to }),
    command({ ...range, to: '2028-04-04T00:00:00.000Z' }),
    command({ ...put, start: end }),
    command({ ...put, key: 'private-id' }),
    command({ ...put, etag: '*' }),
    command({ ...put, etag: '"x","y"' }),
    command({ ...put, clientCode: 'LONGER' }),
    { ...command(put), action: { ...put, description: 'must not be forwarded' } },
  ])
    await expect(googleCalendar(cmd as GoogleCommand, config)).rejects.toMatchObject({
      reason: 'invalid',
    });
  await expect(
    googleCalendar(connect, { ...config, redirectUri: 'http://app.example.test/calendar/google' }),
  ).rejects.toMatchObject({ reason: 'invalid' });
  expect(send).not.toHaveBeenCalled();
});

it.each([
  [401, 'auth'],
  [403, 'limit'],
  [404, 'missing'],
  [409, 'conflict'],
  [410, 'missing'],
  [412, 'conflict'],
  [429, 'limit'],
  [503, 'unavailable'],
] as const)('sanitizes status %i without replaying writes', async (status, reason) => {
  respond(auth);
  respond(privateEvent);
  respond(
    { error: { message: refreshToken, errors: [{ reason: 'userRateLimitExceeded' }] } },
    status,
  );
  await expect(googleCalendar(command({ ...put, etag }), config)).rejects.toEqual(
    new ProviderError(reason),
  );
  expect(send).toHaveBeenCalledTimes(3);
  expect(request(2).method).toBe('PATCH');
  expect(request(2).headers.get('if-match')).toBe(etag);
});

it('never returns partial lists, cyclic cursors, invalid or oversized upstream payloads', async () => {
  respond(auth);
  respond({ items: [event], nextPageToken: 'cursor' });
  respond({ items: [], nextPageToken: 'cursor' });
  await expect(googleCalendar(command(range), config)).rejects.toMatchObject({ reason: 'limit' });
  respond(auth);
  respond({ items: [event, { id: 'malformed' }] });
  await expect(googleCalendar(command(range), config)).rejects.toMatchObject({
    reason: 'unavailable',
  });
  for (const headers of [undefined, { 'Content-Length': '9999999' }]) {
    send.mockResolvedValueOnce(new Response('x'.repeat(headers ? 1 : 20_000), { headers }));
    await expect(googleCalendar(command(range), config)).rejects.toMatchObject({ reason: 'limit' });
  }
});

it('hides transport details and uses a bounded command timeout', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  send.mockRejectedValueOnce(new Error('synthetic-secret ' + refreshToken));
  await expect(googleCalendar(command(range), config)).rejects.toEqual(
    new ProviderError('unavailable'),
  );
  expect(timeout).toHaveBeenCalledWith(15000);
  expect(send).toHaveBeenCalledOnce();
});
