import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, expect, it } from 'vitest';
import {
  SiteReport,
  OnlineReport,
  OnlineAccounts,
  RegisteredAccounts,
  REGISTERED_PAGE_SIZE,
  DEFAULT_EXPERIMENTS,
  RELEASE,
} from '@terafolio/shared';
import { createTestApp, type TestApp } from './helpers/test-app.js';
import { insertUser } from './helpers/db.js';
import { createSession, SESSION_COOKIE } from '../src/auth/session.js';
import { siteTotals, users, sessions } from '../src/db/schema.js';
import { runMaintenance } from '../src/jobs.js';
import { localDay, referral } from '../src/analytics.js';
import { fakeAccount, onboardFull, totpToken } from './helpers/fixtures.js';
import { feedbackBucket } from '../src/experiments.js';

let app: TestApp;
afterEach(async () => app?.close());
const id = randomUUID();
const email = 'owner@example.test';
const createdAt = new Date('2026-01-02T03:04:05.123Z');
const owner = createHash('sha256').update([id, createdAt.getTime(), email].join(':')).digest('hex');
async function login(userId: string, stage: 'full' | 'onboarding' = 'full') {
  const token = await createSession(
    app.db,
    userId,
    stage,
    { ip: '127.0.0.1', ua: 'example' },
    app.clock.now(),
  );
  return { Cookie: SESSION_COOKIE + '=' + token };
}

it('only the configured, verified full account gets the flag and report', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt });
  const cookies = await login(id);
  const other = await login(await insertUser(app.db, { emailVerifiedAt: new Date() }));
  expect((await app.get('/api/analytics/live')).status).toBe(401);
  expect((await app.get('/api/analytics/live', other)).status).toBe(403);
  expect((await app.get('/api/analytics/live', cookies)).status).toBe(403);
  expect((await app.get('/api/analytics')).status).toBe(401);
  expect((await app.get('/api/analytics', cookies)).status).toBe(403);
  await app.db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, id));
  expect((await app.get('/api/analytics', await login(id, 'onboarding'))).status).toBe(403);
  expect((await app.get('/api/analytics', other)).status).toBe(403);
  expect(await (await app.get('/api/auth/me', other)).json()).not.toHaveProperty(
    'canViewAnalytics',
  );
  expect(await (await app.get('/api/auth/me', cookies)).json()).toHaveProperty(
    'canViewAnalytics',
    true,
  );
  expect(
    (await app.get('/api/analytics', { ...cookies, 'X-Terafolio-User': randomUUID() })).status,
  ).toBe(401);
  const res = await app.get('/api/analytics', cookies);
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
  const report = SiteReport.parse(await res.json());
  expect(report.accounts).toMatchObject({ total: 2, verified: 2, day: 2 });
  expect(JSON.stringify(report)).not.toContain(email);
  expect(JSON.stringify(report)).not.toContain(id);
  await app.db.update(users).set({ createdAt: new Date() }).where(eq(users.id, id));
  expect((await app.get('/api/analytics', cookies)).status).toBe(403);
});
it('optionally requires recent proof on every owner endpoint without affecting other accounts', async () => {
  app = await createTestApp({ analyticsOwner: owner, analyticsRequire2fa: true });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: createdAt });
  const viewer = await login(id);
  const peer = await login(await insertUser(app.db, { emailVerifiedAt: createdAt }));
  expect((await app.get('/api/admin/access')).status).toBe(401);
  expect((await app.get('/api/admin/access', peer)).status).toBe(403);
  expect((await app.post('/api/admin/access', { totp: '111111' }, peer)).status).toBe(403);
  expect((await app.get('/api/auth/me', peer)).status).toBe(200);
  expect(await (await app.get('/api/auth/me', peer)).json()).not.toHaveProperty('analyticsStepUp');
  expect(await (await app.get('/api/auth/me', viewer)).json()).toHaveProperty(
    'analyticsStepUp',
    true,
  );
  expect(await (await app.get('/api/admin/access', viewer)).json()).toEqual({ status: 'enroll' });
  expect(await (await app.post('/api/admin/access', { totp: '111111' }, viewer)).json()).toEqual({
    status: 'enroll',
  });
  const reports = async (cookies: { Cookie: string }, status: number) => {
    for (const route of ['/api/analytics', '/api/analytics/live', '/api/admin/online-accounts']) {
      expect((await app.get(route, cookies)).status).toBe(status);
    }
    expect((await app.post('/api/admin/registered-accounts', firstPage, cookies)).status).toBe(
      status,
    );
  };
  await reports(viewer, 403);
  expect((await app.post('/api/admin/experiments', DEFAULT_EXPERIMENTS, viewer)).status).toBe(403);
  const start = app.clock.now();
  const jar = app.withJar();
  const { body, totpSecret, backupCodes } = await onboardFull(jar, 'admin@example.test');
  app.config.analyticsOwner = createHash('sha256')
    .update([body.userId, start.getTime(), body.email].join(':'))
    .digest('hex');
  const otherSession = await login(body.userId);
  const current = await login(body.userId);
  await reports(current, 403);
  expect(await (await app.get('/api/admin/access', current)).json()).toEqual({ status: 'verify' });
  app.clock.advance(31000);
  const factor = { totp: totpToken(totpSecret, app.clock.now()) };
  expect(
    (await app.post('/api/admin/access', { ...factor, backupCode: 'bad' }, current)).status,
  ).toBe(400);
  expect(await (await app.post('/api/admin/access', factor, current)).json()).toEqual({
    status: 'granted',
    validForMs: 900000,
  });
  await reports(current, 200);
  await reports(otherSession, 403);
  app.clock.advance(60000);
  expect(await (await app.post('/api/admin/access', factor, current)).json()).toEqual({
    status: 'granted',
    validForMs: 840000,
  });
  app.clock.advance(840000);
  await reports(current, 403);
  expect(
    (await app.post('/api/admin/access', { backupCode: backupCodes[0] }, current)).status,
  ).toBe(200);
  await reports(current, 200);
  expect(
    (await app.post('/api/admin/access', { backupCode: backupCodes[0] }, otherSession)).status,
  ).toBe(401);
  for (let i = 0; i < 3; i++)
    expect((await app.post('/api/admin/access', { backupCode: 'bad' }, otherSession)).status).toBe(
      401,
    );
  expect((await app.post('/api/admin/access', { backupCode: 'bad' }, otherSession)).status).toBe(
    429,
  );
  expect(
    (
      await jar.post('/api/auth/login', {
        email: body.email,
        authKey: body.authKey,
        totp: totpToken(totpSecret, app.clock.now()),
      })
    ).status,
  ).toBe(200);
  expect((await jar.get('/api/analytics')).status).toBe(200);
  app.clock.advance(1000);
  await app.db
    .update(users)
    .set({ totpEnabledAt: app.clock.now() })
    .where(eq(users.id, body.userId));
  await reports(current, 403);
  expect((await jar.get('/api/analytics')).status).toBe(403);
});

it('lists verified connected accounts only for the owner, independent of navigation data', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: new Date() });
  const viewer = await login(id);
  const peer = 'active@example.test';
  const peerId = await insertUser(app.db, { email: peer, emailVerifiedAt: new Date() });
  const a = await login(peerId),
    b = await login(peerId);
  const other = await login(
    await insertUser(app.db, { email: 'dormant@example.test', emailVerifiedAt: new Date() }),
  );
  const path = '/api/admin/online-accounts';
  expect((await app.get(path)).status).toBe(401);
  expect((await app.get(path, a)).status).toBe(403);
  expect((await app.get(path, await login(id, 'onboarding'))).status).toBe(403);
  expect((await app.get(path, { ...viewer, 'X-Terafolio-User': peerId })).status).toBe(401);
  async function read() {
    const res = await app.get(path, viewer);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
    const value = await res.json();
    expect(Object.keys(value as object)).toEqual(['accounts']);
    return OnlineAccounts.parse(value).accounts;
  }
  await app.post('/api/presence', { tab: randomUUID(), seq: 1, page: 'l' }, other);
  expect(await read()).toEqual([]);
  const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
  async function connect(headers: Record<string, string>) {
    const res = await app.get('/api/sync/events', headers);
    expect(res.status).toBe(200);
    const reader = res.body?.getReader();
    if (!reader) throw Error('Missing stream');
    readers.push(reader);
    await reader.read();
    return reader;
  }
  try {
    await connect({ ...other, DNT: '1' });
    await connect({ ...other, 'Sec-GPC': '1' });
    await connect(viewer);
    const first = await connect(a);
    const tab = await connect(a);
    await connect(b);
    const initial = await app.db.select().from(sessions);
    const me = { email, sessions: 1 };
    app.clock.advance(5000);
    expect(await read()).toEqual([{ email: peer, sessions: 2 }, me]);
    expect(await app.db.select().from(sessions)).toEqual(initial);
    await first.cancel();
    expect(await read()).toEqual([{ email: peer, sessions: 2 }, me]);
    await tab.cancel();
    expect(await read()).toEqual([{ email: peer, sessions: 1 }, me]);
    await app.db
      .update(sessions)
      .set({ revokedAt: app.clock.now() })
      .where(eq(sessions.userId, peerId));
    expect(await read()).toEqual([me]);
    await app.db.update(users).set({ emailVerifiedAt: null }).where(eq(users.id, id));
    expect((await app.get(path, viewer)).status).toBe(403);
  } finally {
    await Promise.all(readers.map((r) => r.cancel()));
  }
});
const directory = '/api/admin/registered-accounts';
const firstPage = { query: '', page: 1, sort: 'created' };
it('restricts account metadata to the verified owner without refreshing sessions', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt });
  const viewer = await login(id);
  const otherId = await insertUser(app.db, { emailVerifiedAt: createdAt });
  const other = await login(otherId);
  expect((await app.post(directory, firstPage)).status).toBe(401);
  expect((await app.post(directory, firstPage, other)).status).toBe(403);
  expect((await app.post(directory, firstPage, viewer)).status).toBe(403);
  await app.db.update(users).set({ emailVerifiedAt: createdAt }).where(eq(users.id, id));
  expect((await app.post(directory, firstPage, await login(id, 'onboarding'))).status).toBe(403);
  expect(
    (await app.post(directory, firstPage, { ...viewer, 'X-Terafolio-User': otherId })).status,
  ).toBe(401);
  expect(
    (await app.post(directory, firstPage, { ...viewer, Origin: 'https://example.test' })).status,
  ).toBe(403);
  const before = await app.db.select().from(sessions);
  app.clock.advance(5000);
  for (const invalid of [
    { page: 0 },
    { sort: 'unknown' },
    { query: 'a'.repeat(255) },
    { query: '\0' },
    { extra: 'detail' },
  ]) {
    expect((await app.post(directory, { ...firstPage, ...invalid }, viewer)).status).toBe(400);
  }
  const res = await app.post(directory, firstPage, viewer);
  expect(res.status).toBe(200);
  expect(res.headers.get('Cache-Control')).toBe('no-store');
  expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
  const data = RegisteredAccounts.parse(await res.json());
  expect(data.accounts).toHaveLength(2);
  expect(await app.db.select().from(sessions)).toEqual(before);
  await app.db.update(users).set({ createdAt: new Date() }).where(eq(users.id, id));
  expect((await app.post(directory, firstPage, viewer)).status).toBe(403);
});

it('paginates existing registrations once, including unconfirmed accounts, with literal email search', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: createdAt });
  const viewer = await login(id);
  const when = app.clock.now();
  for (let i = 0; i < REGISTERED_PAGE_SIZE; i++) {
    await insertUser(app.db, { email: 'test' + i + '@example.test', createdAt: when });
  }
  const address = 'test_42@example.test';
  const pending = await insertUser(app.db, { email: address, createdAt: when });
  await login(pending, 'onboarding');
  const read = async (input: Partial<typeof firstPage> = {}) =>
    RegisteredAccounts.parse(
      await (await app.post(directory, { ...firstPage, ...input }, viewer)).json(),
    );
  const a = await read();
  const b = await read({ page: 2 });
  expect(a.total).toBe(REGISTERED_PAGE_SIZE + 2);
  expect(a.accounts).toHaveLength(REGISTERED_PAGE_SIZE);
  expect(b.page).toBe(2);
  expect(b.accounts.at(-1)?.email).toBe(email);
  expect(new Set([...a.accounts, ...b.accounts].map((row) => row.email)).size).toBe(a.total);
  expect(await read({ query: ' TEST_ ', sort: 'email', page: 2 })).toEqual({
    page: 1,
    total: 1,
    timingSince: null,
    accounts: [
      {
        email: address,
        createdAt: when.toISOString(),
        lastSeenAt: null,
        emailVerified: false,
        loginCount: 0,
        visibleSeconds: 0,
      },
    ],
  });
  expect((await read({ query: '%' })).total).toBe(0);
  expect((await read({ sort: 'active' })).accounts[0]?.email).toBe(email);
  await app.db.delete(users).where(eq(users.id, pending));
  expect((await read({ query: address })).total).toBe(0);
});

it('keeps only the latest full session contact after cleanup, even if an older device expires later', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: createdAt });
  const viewer = await login(id);
  const peer = 'session@example.test';
  const userId = await insertUser(app.db, { email: peer, emailVerifiedAt: createdAt, createdAt });
  const read = async () =>
    RegisteredAccounts.parse(
      await (await app.post(directory, { ...firstPage, query: peer }, viewer)).json(),
    ).accounts[0];
  await login(userId);
  app.clock.advance(5000);
  const activity = app.clock.now();
  await login(userId);
  await app.db
    .update(sessions)
    .set({ revokedAt: activity })
    .where(eq(sessions.createdAt, activity));
  app.clock.advance(5000);
  await login(userId, 'onboarding');
  const expected = {
    email: peer,
    createdAt: createdAt.toISOString(),
    lastSeenAt: activity.toISOString(),
    emailVerified: true,
    loginCount: 0,
    visibleSeconds: 0,
  };
  expect(await read()).toEqual(expected);
  app.clock.advance(86_400_001);
  await runMaintenance(app);
  expect(await read()).toEqual(expected);
  await app.db.update(sessions).set({ idleExpiresAt: activity }).where(eq(sessions.userId, userId));
  await runMaintenance(app);
  expect(await app.db.select().from(sessions).where(eq(sessions.userId, userId))).toEqual([]);
  expect(await read()).toEqual(expected);
  const report = SiteReport.parse(await (await app.get('/api/analytics', viewer)).json());
  expect(report.accounts).toMatchObject({ week: 2, month: 2 });
  await login(userId);
  expect((await read())?.lastSeenAt).toBe(app.clock.now().toISOString());
});

it('sums only confirmed workspace intervals across devices and visits without storing page details', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: createdAt });
  const viewer = await login(id);
  const peer = 'visible@example.test';
  const userId = await insertUser(app.db, {
    email: peer,
    emailVerifiedAt: createdAt,
    loginCount: 4,
  });
  const a = await login(userId),
    b = await login(userId);
  const tab = randomUUID(),
    other = randomUUID();
  await app.db
    .insert(siteTotals)
    .values({ day: '2026-03-19', metric: 'app_time_started', total: 1 });
  const read = async (sort = 'duration') =>
    RegisteredAccounts.parse(
      await (await app.post(directory, { ...firstPage, sort }, viewer)).json(),
    );
  const send = async (
    key: string,
    seq: number,
    page: string | null,
    headers: Record<string, string> = {},
  ) => {
    expect((await app.post('/api/presence', { tab: key, seq, page }, headers)).status).toBe(204);
  };
  await send(tab, 1, 'i', a);
  app.clock.advance(5000);
  await send(other, 1, 'k', b);
  app.clock.advance(4000);
  await Promise.all([send(tab, 2, 'l', a), send(other, 2, 'k', b)]);
  app.clock.advance(3000);
  await send(tab, 3, null);
  await send(tab, 2, 'i', a);
  app.clock.advance(3500);
  await send(other, 3, null);
  const snapshot = await read();
  expect(snapshot.timingSince).toBe('2026-03-19');
  expect(snapshot.accounts[0]).toMatchObject({
    email: peer,
    visibleSeconds: 15,
    emailVerified: true,
    loginCount: 4,
  });
  expect(snapshot.accounts[1]).toMatchObject({ email, visibleSeconds: 0, loginCount: 0 });
  app.clock.advance(60000);
  await send(tab, 4, 'profile', a);
  app.clock.advance(2500);
  await send(tab, 5, 'l', a);
  app.clock.advance(41000);
  await send(tab, 6, 'l', a);
  expect((await read('logins')).accounts[0]?.visibleSeconds).toBe(18);
  await app.db
    .update(sessions)
    .set({ revokedAt: app.clock.now() })
    .where(eq(sessions.userId, userId));
  app.clock.advance(15000);
  await send(tab, 7, 'l', a);
  await send(tab, 8, null);
  expect((await read()).accounts[0]?.visibleSeconds).toBe(18);
  const fresh = await login(userId);
  for (const headers of [
    { ...fresh, DNT: '1' },
    { ...fresh, 'Sec-GPC': '1' },
    { ...fresh, 'User-Agent': 'Googlebot' },
  ]) {
    const key = randomUUID();
    await send(key, 1, 'i', headers);
    app.clock.advance(10000);
    await send(key, 2, 'i', headers);
  }
  await send(tab, 9, 'privacy', fresh);
  app.clock.advance(10000);
  await send(tab, 10, null);
  expect((await read()).accounts[0]?.visibleSeconds).toBe(18);
  expect(JSON.stringify(await read())).not.toContain('profile');
  expect((await app.db.select().from(siteTotals)).map((r) => r.metric).sort()).toEqual([
    'app_time_started',
    'usage_active',
    'usage_d0',
  ]);
});

it('counts only full logins, excluding onboarding resumes and second factor challenges', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: createdAt });
  const viewer = await login(id);
  const body = fakeAccount('login-test@example.test');
  const credentials = { email: body.email, authKey: body.authKey };
  expect((await app.post('/api/auth/register', body)).status).toBe(201);
  expect((await app.post('/api/auth/login', credentials)).status).toBe(200);
  await app.db
    .update(users)
    .set({ emailVerifiedAt: app.clock.now(), totpEnabledAt: app.clock.now() })
    .where(eq(users.id, body.userId));
  expect((await app.post('/api/auth/login', credentials)).status).toBe(401);
  await app.db
    .update(users)
    .set({ passwordOnly: true, totpEnabledAt: null })
    .where(eq(users.id, body.userId));
  expect((await app.post('/api/auth/login', credentials)).status).toBe(200);
  const report = SiteReport.parse(await (await app.get('/api/analytics', viewer)).json());
  expect(report.days[0]?.metrics.login).toBe(1);
  expect(report.days[0]?.metrics.login_denied).toBeUndefined();
});

it('aggregates confirmed workspace use on exact return days once per account', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  const day = localDay(app.clock.now());
  await app.db.insert(siteTotals).values({ day: '2000-01-01', metric: 'usage_started', total: 1 });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: app.clock.now() });
  const use = async () => {
    const viewer = await login(id);
    const tab = randomUUID();
    for (const seq of [1, 2, 3]) {
      await app.post('/api/presence', { tab, seq, page: 'i' }, viewer);
      app.clock.advance(1000);
    }
    return viewer;
  };
  await use();
  for (const gap of [1, 1, 5, 23]) {
    app.clock.advance(gap * 86400000 - 3000);
    await use();
  }
  const report = SiteReport.parse(await (await app.get('/api/analytics', await login(id))).json());
  expect(report.accounts).toMatchObject({ dau: 1, mau: 1 });
  expect(report.days.find((row) => row.day === day)?.metrics).toEqual({
    usage_active: 1,
    usage_d0: 1,
    usage_d1: 1,
    usage_d7: 1,
    usage_d30: 1,
    usage_verified: 1,
    usage_activated: 1,
  });
  expect(report.days.filter((row) => row.metrics.usage_active === 1)).toHaveLength(5);
});

it('counts active accounts once, shows only visible page types, and never prolongs sessions', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: new Date() });
  const viewer = await login(id);
  const peer = 'second@example.test';
  const otherId = await insertUser(app.db, { email: peer, emailVerifiedAt: new Date() });
  const a = await login(otherId);
  const b = await login(otherId);
  const initial = await app.db.select().from(sessions);
  const read = async () => {
    const res = await app.get('/api/analytics/live', viewer);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
    const text = await res.text();
    for (const secret of [id, otherId, email, peer, a.Cookie, b.Cookie])
      expect(text).not.toContain(secret);
    return OnlineReport.parse(JSON.parse(text)).online;
  };
  const tab = randomUUID();
  const post = async (
    tab: string,
    seq: number,
    page: string | null,
    headers: Record<string, string> = {},
  ) => {
    const res = await app.post('/api/presence', { tab, seq, page }, headers);
    expect(res.status).toBe(204);
  };
  await post(randomUUID(), 1, 'l', { ...a, DNT: '1' });
  await post(randomUUID(), 1, 'l', { ...b, 'Sec-GPC': '1' });
  expect(await read()).toEqual([]);
  await post(tab, 1, 'i', a);
  await post(randomUUID(), 1, 'profile', b);
  await post(randomUUID(), 1, 'analytics', viewer);
  const guest = randomUUID();
  await post(guest, 1, 'a');
  await post(randomUUID(), 1, 'i');
  await post(randomUUID(), 1, 'a', { DNT: '1' });
  await post(randomUUID(), 1, 'a', { 'Sec-GPC': '1' });
  await post(randomUUID(), 1, 'a', { 'User-Agent': 'Googlebot' });
  expect(
    (await app.post('/api/presence', { tab, seq: 4, page: '/biblioteca/patient' })).status,
  ).toBe(400);
  expect(
    (await app.post('/api/presence', { tab, seq: 4, page: 'i', name: 'secret' }, a)).status,
  ).toBe(400);
  expect(
    (await app.post('/api/presence', { tab, seq: 4, page: 'i', email, seconds: 99 }, a)).status,
  ).toBe(400);
  expect(
    (
      await app.post(
        '/api/presence',
        { tab, seq: 5, page: 'a' },
        { Origin: 'https://invalid.test' },
      )
    ).status,
  ).toBe(403);
  app.clock.advance(5000);
  const rows = await read();
  expect(rows).toMatchObject([
    {
      kind: 'account',
      pages: ['i', 'profile'],
      durations: [
        { page: 'i', currentSeconds: 5, totalSeconds: 5 },
        { page: 'profile', currentSeconds: 5 },
      ],
    },
    { kind: 'self', pages: ['analytics'], durations: [{ page: 'analytics', currentSeconds: 5 }] },
    { kind: 'guest', pages: ['a'], durations: [{ page: 'a', currentSeconds: 5 }] },
  ]);
  expect(JSON.stringify(rows)).not.toContain(tab);
  await post(tab, 3, 'l', a);
  await post(tab, 2, 'j', a);
  await post(guest, 3, null);
  await post(guest, 2, 'a');
  expect(await read()).toMatchObject([
    {
      number: rows[0]?.number,
      kind: 'account',
      pages: ['profile', 'l'],
      durations: [
        { page: 'i', currentSeconds: null, totalSeconds: 5 },
        { page: 'profile', currentSeconds: 5 },
        { page: 'l', currentSeconds: 0 },
      ],
    },
    { kind: 'self' },
  ]);
  expect(await app.db.select().from(sessions)).toEqual(initial);
  await app.db
    .update(sessions)
    .set({ revokedAt: app.clock.now() })
    .where(eq(sessions.userId, otherId));
  expect(await read()).toMatchObject([{ kind: 'self' }]);
  app.clock.advance(41_000);
  expect(await read()).toEqual([]);
  const history = await (await app.get('/api/analytics', viewer)).text();
  expect(history).not.toContain(peer);
  expect(history).not.toContain(email);
  expect((await app.db.select().from(siteTotals)).map((r) => r.metric).sort()).toEqual([
    'usage_active',
    'usage_d0',
  ]);
});
it('counts visible intervals once across devices, accumulates revisits and forgets the visit on exit', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: new Date() });
  const viewer = await login(id);
  const otherId = await insertUser(app.db, {
    email: 'peer@example.test',
    emailVerifiedAt: new Date(),
  });
  const a = await login(otherId);
  const b = await login(otherId);
  const tabA = randomUUID(),
    tabB = randomUUID();
  const send = async (tab: string, seq: number, page: string | null) => {
    const headers = page ? (tab === tabA ? a : b) : {};
    expect((await app.post('/api/presence', { tab, seq, page }, headers)).status).toBe(204);
  };
  const snapshot = async () =>
    OnlineReport.parse(await (await app.get('/api/analytics/live', viewer)).json()).online;
  await send(tabA, 1, 'l');
  app.clock.advance(5000);
  await send(tabB, 1, 'l');
  app.clock.advance(3000);
  await send(tabA, 2, 'l');
  app.clock.advance(2000);
  await send(tabA, 3, 'i');
  app.clock.advance(4000);
  await send(tabB, 2, null);
  app.clock.advance(3000);
  await send(tabA, 4, 'l');
  app.clock.advance(2000);
  const [active] = await snapshot();
  expect(active?.durations).toEqual([
    { page: 'l', currentSeconds: 2, totalSeconds: 16 },
    { page: 'i', currentSeconds: null, totalSeconds: 7 },
  ]);
  await send(tabA, 5, null);
  expect(await snapshot()).toEqual([]);
  app.clock.advance(2000);
  await send(tabA, 6, 'l');
  expect((await snapshot())[0]?.durations).toEqual([
    { page: 'l', currentSeconds: 0, totalSeconds: 0 },
  ]);
  app.clock.advance(41000);
  await send(tabB, 3, 'i');
  expect((await snapshot())[0]?.durations).toEqual([
    { page: 'i', currentSeconds: 0, totalSeconds: 0 },
  ]);
  await app.db.update(users).set({ disabledAt: app.clock.now() }).where(eq(users.id, otherId));
  expect(await snapshot()).toEqual([]);
});
it('only accepts fixed, same-origin public actions, with no free-form data', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: new Date() });
  const cookies = await login(id);
  const post = (body: string, h?: Record<string, string>) => app.post('/api/site-event', body, h);
  app.app.get('/bun-venit', (c) => c.html('<h1>Test</h1>'));
  expect((await post('view_home', { Origin: 'https://others.example' })).status).toBe(403);
  expect((await post('secret-value')).status).toBe(400);
  expect((await post('x'.repeat(49))).status).toBe(413);
  expect((await post('view_home')).status).toBe(204);
  await post('view_home', { DNT: '1' });
  await post('view_home', { 'Sec-GPC': '1' });
  expect((await post('flow_ijka')).status).toBe(204);
  expect((await post('flow_ijka', { DNT: '1' })).status).toBe(204);
  for (const invalid of [
    'flow_ii',
    'flow_xx',
    'flow_abcdefg',
    'flow_a',
    'flow_foo/',
    'flow_12345',
  ]) {
    expect((await post(invalid)).status).toBe(400);
  }
  await app.get('/bun-venit', {
    Referer: 'https://chatgpt.com/private?q=secret-value',
    'user-agent': 'Mobile',
  });
  await app.get('/bun-venit', { 'user-agent': 'OAI-SearchBot/1.2' });
  await app.get('/bun-venit?utm_source=secret-value');
  await app.get('/bun-venit?utm_source=gemini', { DNT: '1' });
  await app.get('/api/analytics', cookies);
  await post('view_home');
  const report = SiteReport.parse(await (await app.get('/api/analytics', cookies)).json());
  expect(report.days[0]?.metrics).toEqual({
    view_home: 2,
    source_chatgpt: 1,
    source_other: 1,
    device_phone: 1,
    device_other: 1,
    html: 2,
    bot_openai: 1,
    flow_ijka: 1,
  });
  expect(JSON.stringify(await app.db.select().from(siteTotals))).not.toContain('secret-value');
  await app.db.insert(siteTotals).values({ day: '2001-01-01', metric: 'html', total: 3 });
  await runMaintenance(app);
  expect(
    await app.db.select().from(siteTotals).where(eq(siteTotals.day, '2001-01-01')),
  ).toHaveLength(1);
  app.clock.advance(91 * 86400_000);
  await runMaintenance(app);
  await runMaintenance(app);
  const full = SiteReport.parse(await (await app.get('/api/analytics', await login(id))).json());
  expect(full.olderFlows).toEqual({ flow_ijka: 1 });
  expect(full.days[0]?.metrics).toEqual({ html: 3 });
  expect(
    await app.db.select().from(siteTotals).where(eq(siteTotals.metric, 'flow_ijka')),
  ).toHaveLength(0);
  expect(
    await app.db.select().from(siteTotals).where(eq(siteTotals.metric, 'view_home')),
  ).toHaveLength(1);
});
it('uses Romanian dates and exact referrer hosts', () => {
  expect(localDay(new Date('2026-06-01T21:15:00Z'))).toBe('2026-06-02');
  expect(referral(new URL('https://example.org/'), 'https://chatgpt.com.evil.example')).toBe(
    'other',
  );
  expect(referral(new URL('https://example.org/?utm_source=perplexity.ai'), null)).toBe(
    'perplexity',
  );
});

it('aggregates broad device classes and fixed release codes, honors opt-outs and never collects exception text', async () => {
  app = await createTestApp({ analyticsOwner: owner, blobQuotaBytes: 1000 });
  const now = app.clock.now();
  await insertUser(app.db, {
    id,
    email,
    createdAt,
    emailVerifiedAt: now,
    storageBytes: 250,
    lastVisibleDay: localDay(now),
  });
  await insertUser(app.db, {
    storageBytes: 850,
    lastVisibleDay: localDay(new Date(now.getTime() - 6 * 86400000)),
  });
  await insertUser(app.db, {
    storageBytes: 20,
    lastVisibleDay: localDay(new Date(now.getTime() - 7 * 86400000)),
  });
  await insertUser(app.db, { storageBytes: 55, disabledAt: now, lastVisibleDay: localDay(now) });
  const cookies = await login(id);
  app.app.get('/api/synthetic', (c) => c.body(null, 503));
  const ua = { 'User-Agent': 'Android Tablet' };
  await app.get('/api/synthetic', ua);
  await app.get('/api/synthetic', { ...ua, DNT: '1' });
  // The tablet should have just one counted request, despite these calls.
  await app.post('/api/portal/guest', {}, ua);
  await app.post('/api/portal/owner', {}, ua);
  await app.post('/api/calendar/sync', {}, ua);
  await app.get('/api/calendar/config', ua);
  const post = (body: string, headers: Record<string, string> = {}) =>
    app.post('/api/site-event', body, { 'User-Agent': 'iPhone Mobile', ...headers });
  const key = 'app_' + RELEASE + '_runtime';
  expect((await post(key)).status).toBe(204);
  expect((await post(key, { 'Sec-GPC': '1' })).status).toBe(204);
  expect((await post(key, { 'User-Agent': 'Googlebot' })).status).toBe(204);
  for (const payload of [
    key + '_private',
    'app_19991231x_render',
    'api_' + RELEASE + '_error',
    'vote_mobile',
  ]) {
    expect((await post(payload)).status).toBe(400);
  }
  const report = SiteReport.parse(await (await app.get('/api/analytics', cookies)).json());
  expect(report.accounts).toMatchObject({ dau: 1, wau: 2, mau: 3 });
  expect(report.storage).toMatchObject({ used: 1120, quota: 1000, nearQuota: 1 });
  expect(report.storage?.database).toBeGreaterThan(0);
  expect(report.days[0]?.metrics).toMatchObject({
    [key + '_phone']: 1,
    ['api_' + RELEASE + '_error_tablet']: 1,
    ['api_' + RELEASE + '_request_tablet']: 1,
    errors: 1,
  });
  expect(report.release).toBe(RELEASE);
  expect(JSON.stringify(report)).not.toContain('private');
});

it('protects rollout controls, assigns a stable subset and counts only explicit bounded votes', async () => {
  app = await createTestApp({ analyticsOwner: owner });
  await insertUser(app.db, { id, email, createdAt, emailVerifiedAt: createdAt });
  const viewer = await login(id);
  const peerId = await insertUser(app.db, { emailVerifiedAt: createdAt });
  const peer = await login(peerId);
  const otherDevice = await login(peerId);
  const path = '/api/admin/experiments';
  const vote = { topic: 'appointments' };
  expect((await app.post(path, DEFAULT_EXPERIMENTS, peer)).status).toBe(403);
  expect(
    (await app.post(path, { ...DEFAULT_EXPERIMENTS, feedbackPercent: 101 }, viewer)).status,
  ).toBe(400);
  expect((await app.post('/api/feedback', vote)).status).toBe(401);
  for (const headers of [{ DNT: '1' }, { 'Sec-GPC': '1' }]) {
    expect(await (await app.get('/api/feedback', { ...peer, ...headers })).json()).toEqual({
      available: false,
    });
    expect((await app.post('/api/feedback', vote, { ...peer, ...headers })).status).toBe(403);
  }
  const bucket = feedbackBucket(app.config.serverHmacSecret, peerId);
  const flags = { revision: 0, feedbackPercent: bucket, lineChart: true };
  expect((await app.post(path, flags, viewer)).status).toBe(200);
  expect((await app.post(path, flags, viewer)).status).toBe(409);
  expect((await app.post('/api/feedback', vote, peer)).status).toBe(403);
  expect(
    (await app.post(path, { ...flags, revision: 1, feedbackPercent: bucket + 1 }, viewer)).status,
  ).toBe(200);
  for (const headers of [peer, otherDevice]) {
    expect(await (await app.get('/api/feedback', headers)).json()).toEqual({ available: true });
  }
  expect((await app.post('/api/feedback', { ...vote, message: 'private' }, peer)).status).toBe(400);
  expect((await app.post('/api/feedback', { topic: 'private' }, peer)).status).toBe(400);
  const attempts = await Promise.all(
    [peer, otherDevice].map((headers) => app.post('/api/feedback', vote, headers)),
  );
  expect(attempts.map((r) => r.status).sort()).toEqual([204, 429]);
  const report = SiteReport.parse(await (await app.get('/api/analytics', viewer)).json());
  expect(report.experiments).toEqual({ revision: 2, feedbackPercent: bucket + 1, lineChart: true });
  expect(report.days[0]?.metrics).toEqual({ vote_appointments: 1 });
  expect(JSON.stringify(report)).not.toContain(peerId);
  app.clock.advance(86400000);
  expect((await app.post('/api/feedback', vote, otherDevice)).status).toBe(204);
});
