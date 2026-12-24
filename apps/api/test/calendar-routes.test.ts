import { afterEach, expect, it, vi } from 'vitest';
import { createTestApp, type TestApp } from './helpers/test-app.js';
import { insertUser } from './helpers/db.js';
import { createSession, SESSION_COOKIE } from '../src/auth/session.js';
import { readGoogleCredential } from '../src/calendar/routes.js';
import * as apple from '../src/calendar/apple.js';

let app: TestApp;
afterEach(async () => {
  vi.restoreAllMocks();
  await app?.close();
});
const path = '/api/calendar/sync';
const config = '/api/calendar/config';
async function owner() {
  app = await createTestApp();
  const id = await insertUser(app.db, { emailVerifiedAt: new Date() });
  const session = await createSession(
    app.db,
    id,
    'full',
    { ip: '127.0.0.1', ua: 'test' },
    app.clock.now(),
  );
  return { Cookie: SESSION_COOKIE + '=' + session, 'X-Terafolio-User': id };
}
const fake = {
  provider: 'apple',
  email: 'exemplu@example.test',
  password: 'aaaa-aaaa-aaaa-aaaa',
  op: 'connect',
};

it('accepts only a Google web client explicitly registered for this deployment', () => {
  const origin = 'https://cabinet.example.test';
  const web = {
    client_id: '123-abc.apps.googleusercontent.com',
    client_secret: 'sample-secret',
    redirect_uris: [origin + '/calendar/google'],
  };
  expect(readGoogleCredential({ web }, origin)?.redirectUri).toBe(web.redirect_uris[0]);
  expect(readGoogleCredential({ web }, 'https://elsewhere.test')).toBeNull();
  expect(readGoogleCredential({ installed: web }, origin)).toBeNull();
});
it('requires full owner and origin before supplier access and fails closed if Google is absent', async () => {
  const headers = await owner();
  const provider = vi.spyOn(apple, 'appleCalendar').mockRejectedValue(Error('synthetic secret'));
  expect((await app.get(config)).status).toBe(401);
  expect(await (await app.get(config, headers)).json()).toEqual({ clientId: null });
  expect((await app.post(path, fake)).status).toBe(401);
  expect((await app.post(path, fake, { Cookie: headers.Cookie })).status).toBe(403);
  expect((await app.post(path, fake, { ...headers, 'X-Terafolio-User': 'different' })).status).toBe(
    401,
  );
  expect(
    (await app.post(path, fake, { ...headers, Origin: 'https://elsewhere.test' })).status,
  ).toBe(403);
  expect((await app.post(path, { ...fake, patient: 'private' }, headers)).status).toBe(400);
  expect((await app.post(path, { ...fake, password: 'not-an-app-password' }, headers)).status).toBe(
    400,
  );
  expect(provider).not.toHaveBeenCalled();
  const disabled = await app.post(
    path,
    { op: 'connect', provider: 'google', code: 'sample', verifier: 'a'.repeat(43) },
    headers,
  );
  expect(await disabled.json()).toEqual({ kind: 'failure', reason: 'disabled' });
  const failure = await app.post(path, fake, headers);
  expect(failure.headers.get('Cache-Control')).toBe('no-store');
  expect(await failure.json()).toEqual({ kind: 'failure', reason: 'unavailable' });
  expect(provider).toHaveBeenCalledOnce();
});
it('accepts only opaque event keys, times and short codes, rate limits setup', async () => {
  const headers = await owner();
  const provider = vi
    .spyOn(apple, 'appleCalendar')
    .mockResolvedValue({ kind: 'connected', calendar: 'cal' });
  const action = {
    op: 'put',
    key: 'f'.repeat(32),
    start: '2030-01-02T10:00:00.000Z',
    end: '2030-01-02T11:00:00.000Z',
    clientCode: 'AX7',
    etag: null,
  };
  const msg = { ...fake, op: 'sync', calendar: 'cal', action };
  for (const patch of [
    { note: 'private' },
    { clientCode: 'ABCDE' },
    { clientCode: 'A\nB' },
    { end: action.start },
  ]) {
    expect(
      (await app.post(path, { ...msg, action: { ...action, ...patch } }, headers)).status,
    ).toBe(400);
  }
  expect(provider).not.toHaveBeenCalled();
  for (let i = 0; i < 10; i++) expect((await app.post(path, fake, headers)).status).toBe(200);
  expect((await app.post(path, fake, headers)).status).toBe(429);
  expect(provider).toHaveBeenCalledTimes(10);
});
