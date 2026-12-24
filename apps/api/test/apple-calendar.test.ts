import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalendarReply, type CalendarAction } from '@terafolio/shared';
import { appleCalendar } from '../src/calendar/apple.js';
import { ProviderError, type AppleCommand } from '../src/calendar/provider.js';

// All DAV exchanges use synthetic fixtures. A missing mocked response is an error.
const login = {
  provider: 'apple' as const,
  email: 'fixture@example.invalid',
  password: 'xxxx-xxxx-xxxx-xxxx',
};
const connect = { ...login, op: 'connect' as const };
const calendar = 'a123b456-c000-d111-e222-f33344455566';
const principal = '/123456789/principal/';
const partition = 'https://p47-caldav.icloud.com';
const home = '/123456789/calendars/';
const collection = home + calendar + '/';
const key = '0123456789abcdef0123456789abcdef';
const resource = 'terafolio-' + key + '.ics';
const uid = 'terafolio-' + key + '@terafolio.local';
const etag = '"v1"';
const start = '2027-01-03T08:30:00.000Z';
const end = '2027-01-03T09:20:00.000Z';
const put = { op: 'put' as const, key, etag: null, start, end, clientCode: 'AX7' };
const list = {
  op: 'list' as const,
  from: '2027-01-01T00:00:00.000Z',
  to: '2027-02-01T00:00:00.000Z',
};
const remove = { op: 'delete' as const, key, etag };
const sync = (action: CalendarAction): AppleCommand => ({ ...login, op: 'sync', calendar, action });

function xml(content: string) {
  return new Response(
    `<?xml version="1.0"?><multistatus xmlns="DAV:" xmlns:cd="urn:ietf:params:xml:ns:caldav">${content}</multistatus>`,
    { status: 207 },
  );
}
const row = (href: string, properties: string) =>
  `<response><href>${href}</href><propstat><prop>${properties}</prop><status>HTTP/1.1 200 OK</status></propstat></response>`;
function discovery() {
  return [
    xml(
      row('/', '<current-user-principal><href>' + principal + '</href></current-user-principal>'),
    ),
    xml(
      row(
        principal,
        '<cd:calendar-home-set><href>' +
          partition +
          ':443' +
          home +
          '</href></cd:calendar-home-set>',
      ),
    ),
  ];
}
function folder(name = 'Terafolio', path = collection, owner = principal, extra = '') {
  return row(
    path,
    `<displayname>${name}</displayname><resourcetype><collection/><cd:calendar/>${extra}</resourcetype><owner><href>${owner}</href></owner>`,
  );
}
function setup() {
  return [...discovery(), xml(folder())];
}
const schedule = 'DTSTART:20270103T083000Z\r\nDTEND:20270103T092000Z';
const item = (id = uid, details = schedule) =>
  ['BEGIN:VEVENT', 'UID:' + id, details, 'END:VEVENT'].join('\r\n');
const event = (content = item(), name = resource, version = '&quot;v1&quot;') =>
  row(
    'https://caldav.icloud.com' + collection + name,
    `<getetag>${version}</getetag><cd:calendar-data><![CDATA[BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${content}\r\nEND:VCALENDAR]]></cd:calendar-data>`,
  );

let responses: (Response | Error)[];
let calls: {
  method: string;
  url: string;
  headers: Headers;
  body: string;
  redirect?: RequestRedirect;
  signal?: AbortSignal | null;
}[];
beforeEach(() => {
  calls = [];
  responses = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      calls.push({
        url,
        method: options.method ?? 'GET',
        headers: new Headers(options.headers),
        body: String(options.body ?? ''),
        redirect: options.redirect,
        signal: options.signal,
      });
      const reply = responses.shift();
      if (!reply) throw Error('Missing fixture');
      if (reply instanceof Error) throw reply;
      return reply;
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('Apple CalDAV discovery', () => {
  it('finds the existing private calendar across permitted partition hosts without reading other events', async () => {
    responses = [...discovery(), xml(folder('Personal', home + 'personal/') + folder())];
    const result = await appleCalendar(connect);
    expect(result).toEqual({ kind: 'connected', calendar });
    expect(calls.map((c) => [c.method, c.url, c.headers.get('Depth')])).toEqual([
      ['PROPFIND', 'https://caldav.icloud.com/', '0'],
      ['PROPFIND', 'https://caldav.icloud.com' + principal, '0'],
      ['PROPFIND', partition + home, '1'],
    ]);
    for (const call of calls) {
      expect(call.redirect).toBe('manual');
      expect(call.signal).toBeInstanceOf(AbortSignal);
      expect(call.headers.get('authorization')).toBe(
        'Basic ' + Buffer.from(login.email + ':' + login.password).toString('base64'),
      );
      expect(call.body).not.toContain('calendar-data');
      expect(call.url + call.body).not.toContain(login.email);
      expect(call.url + call.body).not.toContain(login.password);
    }
  });

  it('creates only a missing collection using a random safe segment and conditional MKCALENDAR', async () => {
    responses = [
      ...discovery(),
      xml(folder('Personal', home + 'personal/')),
      new Response(null, { status: 201 }),
    ];
    const result = await appleCalendar(connect);
    if (result.kind !== 'connected') throw Error('connect failed');
    expect(result.calendar).toMatch(/^[a-fA-F0-9-]{36}$/);
    expect(calls[3]?.method).toBe('MKCALENDAR');
    expect(calls[3]?.url).toBe(partition + home + result.calendar + '/');
    expect(calls[3]?.headers.get('if-none-match')).toBe('*');
    expect(calls[3]?.body).toContain('<D:displayname>Terafolio</D:displayname>');
  });

  it('rejects renamed, duplicated, shared and foreign collections without reading events', async () => {
    for (const folders of [
      folder('Personal'),
      folder() + folder('Terafolio', home + 'another/'),
      folder('Terafolio', collection, '/999/principal/'),
      folder(
        'Terafolio',
        collection,
        principal,
        '<shared-owner xmlns="http://calendarserver.org/ns/"/>',
      ),
    ]) {
      responses = [...discovery(), xml(folders)];
      await expect(appleCalendar(sync(list))).rejects.toBeInstanceOf(ProviderError);
    }
    expect(calls.every((call) => call.method === 'PROPFIND')).toBe(true);
  });

  it('does not create another calendar after incomplete discovery', async () => {
    for (const body of [
      '',
      row(home, '<resourcetype><collection/></resourcetype>') +
        '<response><href>' +
        collection +
        '</href><status>HTTP/1.1 403 Forbidden</status></response>',
    ]) {
      responses = [...discovery(), xml(body)];
      await expect(appleCalendar(connect)).rejects.toMatchObject({ reason: 'unavailable' });
    }
    expect(calls.every((call) => call.method === 'PROPFIND')).toBe(true);
  });
});

describe('Apple CalDAV events', () => {
  it('returns only exact managed timing plus busy windows, including all-day and expanded recurring events', async () => {
    const privateText = 'SUMMARY:Private title\r\nDESCRIPTION:Private notes';
    const foreign = item(
      'private-event',
      privateText + '\r\nDTSTART;TZID=Europe/Bucharest:20270106T090000\r\nDURATION:PT1H',
    );
    const recurring = item(
      'recurring',
      'RECURRENCE-ID:20270111T090000Z\r\nDTSTART:20270111T090000Z\r\nDTEND:20270111T094000Z',
    );
    const ignored = item('ignored', schedule + '\r\nTRANSP:TRANSPARENT');
    const cancelled = item('cancelled', schedule + '\r\nSTATUS:CANCELLED');
    responses = [
      ...setup(),
      xml(
        [
          event(item(uid, schedule + '\r\n' + privateText)),
          event(foreign, 'other.ics'),
          event(recurring, 'repeat.ics'),
          event(item('all-day', 'DTSTART;VALUE=DATE:20270114'), 'all.ics'),
          event(ignored, 'ignore.ics'),
          event(cancelled, 'cancelled.ics'),
        ].join(''),
      ),
    ];
    const result = await appleCalendar(sync(list));
    expect(CalendarReply.parse(result)).toEqual({
      kind: 'list',
      events: [{ key, etag, start, end }],
      busy: [
        { start: '2027-01-06T07:00:00.000Z', end: '2027-01-06T08:00:00.000Z' },
        { start: '2027-01-11T09:00:00.000Z', end: '2027-01-11T09:40:00.000Z' },
        { start: '2027-01-13T22:00:00.000Z', end: '2027-01-14T22:00:00.000Z' },
      ],
    });
    expect(calls[3]?.url).toBe(partition + collection);
    expect(calls[3]?.body).toContain('C:expand start="20270101T000000Z" end="20270201T000000Z"');
    expect(calls[3]?.body).not.toMatch(/SUMMARY|DESCRIPTION|ATTENDEE/);
  });

  it('creates a short-code event with only a managed UID and UTC times and returns no code', async () => {
    responses = [...setup(), new Response(null, { status: 201, headers: { etag } })];
    const result = await appleCalendar(sync(put));
    expect(result).toEqual({ kind: 'put', event: { key, etag, start, end } });
    const request = calls[3];
    expect(request?.method).toBe('PUT');
    expect(request?.url).toBe(partition + collection + resource);
    expect(request?.headers.get('if-none-match')).toBe('*');
    expect(request?.body.split('\r\n')).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Terafolio//Calendar//RO',
      'BEGIN:VEVENT',
      'UID:' + uid,
      expect.stringMatching(/^DTSTAMP:\d{8}T\d{6}Z$/),
      'DTSTART:20270103T083000Z',
      'DTEND:20270103T092000Z',
      'SUMMARY:Ședință · AX7',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ]);
  });

  it('escapes RFC 5545 TEXT delimiters and reads back the new ETag after server normalization', async () => {
    responses = [...setup(), new Response(null, { status: 201 }), xml(event())];
    expect(await appleCalendar(sync({ ...put, clientCode: 'A,;\\' }))).toEqual({
      kind: 'put',
      event: { key, etag, start, end },
    });
    expect(calls[3]?.body).toContain('SUMMARY:Ședință · A\\,\\;\\\\\r\n');
    expect(calls[4]?.method).toBe('REPORT');
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(1);
  });

  it('checks the UID and current version before conditional update or deletion', async () => {
    const changed = '"v2"';
    responses = [
      ...setup(),
      xml(event()),
      new Response(null, { status: 204, headers: { etag: changed } }),
    ];
    expect(await appleCalendar(sync({ ...put, etag }))).toEqual({
      kind: 'put',
      event: { key, etag: changed, start, end },
    });
    expect(calls[3]?.body).toContain('<D:href>' + collection + resource + '</D:href>');
    expect(calls[4]?.headers.get('if-match')).toBe(etag);
    responses = [...setup(), xml(event()), new Response(null, { status: 204 })];
    expect(await appleCalendar(sync(remove))).toEqual({ kind: 'deleted' });
    expect(calls[9]?.method).toBe('DELETE');
    expect(calls[9]?.headers.get('if-match')).toBe(etag);
  });

  it('refuses to modify another event, another version, a recurrence or an invitation', async () => {
    for (const entry of [
      event(item('foreign')),
      event(item(), 'other.ics'),
      event(item(), resource, '"changed"'),
      event(item(uid, schedule + '\r\nATTENDEE:')),
      event(item(uid, schedule + '\r\nRRULE:FREQ=WEEKLY')),
    ]) {
      responses = [...setup(), xml(entry)];
      await expect(appleCalendar(sync(remove))).rejects.toMatchObject({ reason: 'conflict' });
    }
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('flags ambiguous managed events instead of silently reporting a deletion', async () => {
    for (const body of [
      event(item(), 'renamed.ics'),
      event() + event(),
      event(item(), resource, 'W/"weak"'),
    ]) {
      responses = [...setup(), xml(body)];
      await expect(appleCalendar(sync(list))).rejects.toMatchObject({ reason: 'conflict' });
    }
  });
});

describe('Apple CalDAV request boundaries', () => {
  it('rejects invalid credentials, code injection, validators, paths and ranges before fetching', async () => {
    const commands: AppleCommand[] = [
      { ...connect, password: 'not-an-apple-app-password' },
      { ...sync(list), op: 'sync', action: list, calendar: '..' },
      sync({ ...put, clientCode: 'A\nBC' }),
      sync({ ...put, clientCode: 'ABCDE' }),
      sync({ ...remove, etag: '*' }),
      sync({ ...remove, etag: '"a","b"' }),
      sync({ ...remove, etag: 'W/"abc"' }),
      sync({ ...list, from: list.to }),
      sync({ ...list, to: '2035-02-01T00:00:00.000Z' }),
    ];
    for (const cmd of commands)
      await expect(appleCalendar(cmd)).rejects.toMatchObject({ reason: 'invalid' });
    expect(calls).toHaveLength(0);
  });

  it('does not send credentials to untrusted discovery or redirect destinations', async () => {
    for (const href of [
      'http://caldav.icloud.com/',
      'https://caldav.icloud.com.invalid/',
      'https://user@caldav.icloud.com/',
      'https://caldav.icloud.com:8443/',
      '//localhost/',
      'https://127.0.0.1/',
    ]) {
      responses = [new Response(null, { status: 307, headers: { location: href } })];
      await expect(appleCalendar(connect)).rejects.toMatchObject({ reason: 'invalid' });
    }
    responses = [
      xml(
        row(
          '/',
          '<current-user-principal><href>https://unrelated.invalid/1/principal/</href></current-user-principal>',
        ),
      ),
    ];
    await expect(appleCalendar(connect)).rejects.toMatchObject({ reason: 'invalid' });
    expect(calls.every((c) => c.url === 'https://caldav.icloud.com/')).toBe(true);
  });

  it('never retries a redirected or rejected mutation', async () => {
    for (const status of [307, 412, 429, 500]) {
      responses = [
        ...setup(),
        new Response(null, {
          status,
          headers: { location: 'https://caldav.icloud.com' + collection + resource },
        }),
      ];
      await expect(appleCalendar(sync(put))).rejects.toBeInstanceOf(ProviderError);
    }
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(4);
  });

  it('rejects DTDs, oversize content and malformed responses without exposing provider messages', async () => {
    for (const reply of [
      new Response(
        '<!DOCTYPE root [<!ENTITY x "sensitive">]><multistatus xmlns="DAV:">&x;</multistatus>',
        { status: 207 },
      ),
      new Response('sensitive'.repeat(60_000), { status: 207 }),
      new Response('<xml>sensitive', { status: 207 }),
      new Response('sensitive', { status: 401 }),
      new Error('sensitive ' + login.password),
    ]) {
      responses = [reply];
      const error: unknown = await appleCalendar(connect).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProviderError);
      expect(String(error)).not.toMatch(/sensitive|xxxx|fixture/i);
    }
  });
});
