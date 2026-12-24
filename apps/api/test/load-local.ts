/**
 * Manually invoked, in-process workload. Cannot receive an external target.
 * The test database is freshly provisioned and never shared with Vitest.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { OnlineReport, PullResponse, PushResponse, SiteReport } from '@terafolio/shared';
import { createSession, SESSION_COOKIE } from '../src/auth/session.js';
import { insertUser, makeTestEnvelope } from './helpers/db.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';
import { setupTestDatabase } from './setup/global-setup.js';

const USERS = 300;
const stats = new Map<string, number[]>();
async function check<T>(
  name: string,
  request: () => Promise<Response>,
  parse: (body: unknown) => T,
): Promise<T> {
  const start = performance.now();
  const response = await request();
  assert.equal(response.status, name.startsWith('presence') ? 204 : 200, name);
  const body = response.status === 204 ? null : await response.json();
  const values = stats.get(name) ?? [];
  values.push(performance.now() - start);
  stats.set(name, values);
  return parse(body);
}
function numbers(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const pct = (p: number) => Number((sorted[Math.ceil(p * sorted.length) - 1] ?? 0).toFixed(1));
  return { requests: values.length, p50Ms: pct(0.5), p95Ms: pct(0.95), p99Ms: pct(0.99) };
}

async function exercise(app: TestApp) {
  const now = app.clock.now();
  const accounts = await Promise.all(
    Array.from({ length: USERS }, async (_, i) => {
      const email = 'local-' + i + '@example.test';
      const id = await insertUser(app.db, { email, createdAt: now, emailVerifiedAt: now });
      const token = await createSession(
        app.db,
        id,
        'full',
        { ip: '127.0.0.1', ua: 'Synthetic' },
        now,
      );
      return {
        email,
        id,
        headers: { Cookie: SESSION_COOKIE + '=' + token },
        tab: randomUUID(),
        record: randomUUID(),
      };
    }),
  );
  const owner = accounts[0];
  assert(owner);
  app.config.analyticsOwner = createHash('sha256')
    .update([owner.id, now.getTime(), owner.email].join(':'))
    .digest('hex');
  const start = performance.now();
  const run = async (task: (account: (typeof accounts)[number]) => Promise<unknown>) => {
    const completed = await Promise.allSettled(accounts.map(task));
    const failed = completed.filter((result) => result.status === 'rejected');
    if (failed.length)
      throw new Error(failed.length + ' synthetic requests failed', { cause: failed[0]?.reason });
  };
  await run(({ headers, id }) =>
    check(
      'me',
      () => app.get('/api/auth/me', headers),
      (data) => assert.equal((data as { userId: string }).userId, id),
    ),
  );
  await run(({ tab, headers }) =>
    check(
      'presenceStart',
      () => app.post('/api/presence', { tab, seq: 1, page: 'i' }, headers),
      () => {},
    ),
  );
  await run(({ record, headers }) =>
    check(
      'push',
      () =>
        app.post(
          '/api/sync/push',
          { changes: [{ id: record, baseSeq: 0, deleted: false, envelope: makeTestEnvelope() }] },
          headers,
        ),
      (data) => assert.equal(PushResponse.parse(data).results[0]?.status, 'ok'),
    ),
  );
  await run(({ record, headers }) =>
    check(
      'pull',
      () => app.get('/api/sync/pull?since=0', headers),
      (data) =>
        assert.deepEqual(
          PullResponse.parse(data).records.map((row) => row.id),
          [record],
        ),
    ),
  );
  app.clock.advance(15000);
  await run(({ tab, headers }) =>
    check(
      'presenceConfirm',
      () => app.post('/api/presence', { tab, seq: 2, page: 'k' }, headers),
      () => {},
    ),
  );
  await check(
    'live',
    () => app.get('/api/analytics/live', owner.headers),
    (data) => assert.equal(OnlineReport.parse(data).online.length, USERS),
  );
  await check(
    'report',
    () => app.get('/api/analytics', owner.headers),
    (data) => assert.equal(SiteReport.parse(data).accounts.dau, USERS),
  );
  const elapsed = performance.now() - start;
  const all = [...stats.values()].flat();
  const perRoute = Object.fromEntries([...stats].map(([key, values]) => [key, numbers(values)]));
  console.log(
    'LOAD ' +
      JSON.stringify({
        users: USERS,
        ...numbers(all),
        durationMs: Math.round(elapsed),
        requestsPerSecond: Math.round((all.length * 1000) / elapsed),
        perRoute,
      }),
  );
}
const cleanup = await setupTestDatabase(54617);
try {
  const app = await createTestApp();
  try {
    await exercise(app);
  } finally {
    await app.close();
  }
} finally {
  await cleanup();
}
