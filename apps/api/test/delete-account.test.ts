import { randomBytes, randomUUID } from 'node:crypto';
import { ApiErrorSchema, b64u } from '@terafolio/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDb } from '../src/db/client.js';
import * as logModule from '../src/log.js';
import { requireEnv } from './helpers/db.js';
import { onboardFull, totpToken } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const USER_TABLES = [
  'records',
  'blobs',
  'counters',
  'sessions',
  'email_codes',
  'audit_events',
  'totp_backup_codes',
  'totp_reset_requests',
] as const;

async function rowCounts(userId: string): Promise<Record<string, number>> {
  const admin = createDb(requireEnv('TEST_ADMIN_URL'));
  try {
    const out: Record<string, number> = {};
    for (const table of USER_TABLES) {
      const res = await admin.pool.query<{ n: string }>(
        `select count(*)::text as n from ${table} where user_id = $1`,
        [userId],
      );
      out[table] = Number(res.rows[0]?.n ?? 0);
    }
    const users = await admin.pool.query<{ n: string }>(
      'select count(*)::text as n from users where id = $1',
      [userId],
    );
    out.users = Number(users.rows[0]?.n ?? 0);
    return out;
  } finally {
    await admin.pool.end();
  }
}

async function userIdOf(client: TestApp): Promise<string> {
  return ((await (await client.get('/api/auth/me')).json()) as { userId: string }).userId;
}

/** Writes a record and a blob so the cascade has something to remove. */
async function seedData(client: TestApp): Promise<void> {
  const blobId = randomUUID();
  const put = await client.put(`/api/blobs/${blobId}`, randomBytes(64), {
    'Content-Type': 'application/octet-stream',
    'X-Terafolio-Blob-IV': b64u.encode(randomBytes(12)),
  });
  expect(put.status).toBe(200);
}

describe('DELETE /api/account', () => {
  const cleanups: TestApp[] = [];
  async function makeApp(): Promise<TestApp> {
    const t = await createTestApp();
    cleanups.push(t);
    return t;
  }
  afterEach(async () => {
    vi.restoreAllMocks();
    while (cleanups.length > 0) await cleanups.pop()?.close();
  });

  it('deletes every row of the account, clears the cookie and leaves other accounts intact', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'sterge-a@exemplu.ro');
    await seedData(t);
    const b = t.withJar();
    await onboardFull(b, 'sterge-b@exemplu.ro');
    const aId = await userIdOf(t);
    const bId = await userIdOf(b);
    const before = await rowCounts(aId);
    expect(before.users).toBe(1);
    expect(before.blobs).toBe(1);
    expect(before.sessions).toBeGreaterThan(0);
    const bBefore = await rowCounts(bId);

    const res = await t.delete('/api/account', { authKey: a.body.authKey, confirmation: 'ȘTERG' });
    expect(res.status).toBe(204);
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/);

    const after = await rowCounts(aId);
    expect(Object.values(after).every((n) => n === 0)).toBe(true);
    expect(await rowCounts(bId)).toEqual(bBefore);
  });

  it('rejects a wrong password without deleting anything', async () => {
    const t = await makeApp();
    await onboardFull(t, 'parola-gresita@exemplu.ro');
    const id = await userIdOf(t);
    const res = await t.delete('/api/account', {
      authKey: b64u.encode(randomBytes(32)),
      confirmation: 'STERG',
    });
    expect(res.status).toBe(401);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'invalid_credentials' });
    expect((await rowCounts(id)).users).toBe(1);
  });

  it('rejects confirmation "STERGE" and accepts "sterg"', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'confirmare@exemplu.ro');
    const bad = await t.delete('/api/account', { authKey: a.body.authKey, confirmation: 'STERGE' });
    expect(bad.status).toBe(400);
    expect(ApiErrorSchema.parse(await bad.json())).toEqual({ error: 'invalid_confirmation' });
    const ok = await t.delete('/api/account', { authKey: a.body.authKey, confirmation: 'sterg' });
    expect(ok.status).toBe(204);
  });

  it('old cookies on every device get 401 account_deleted afterwards', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'alt-dispozitiv@exemplu.ro');
    t.clock.advance(31_000);
    const other = t.withJar();
    const login = await other.post('/api/auth/login', {
      email: a.body.email,
      authKey: a.body.authKey,
      totp: totpToken(a.totpSecret, t.clock.now()),
    });
    expect(login.status).toBe(200);

    expect(
      (await t.delete('/api/account', { authKey: a.body.authKey, confirmation: 'ȘTERG' })).status,
    ).toBe(204);
    const res = await other.get('/api/sync/pull?since=0');
    expect(res.status).toBe(401);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'account_deleted' });
    // An unknown cookie is still a plain 401.
    const stranger = t.withJar();
    expect(
      (await stranger.get('/api/auth/me', { cookie: '__Host-terafolio_session=nope' })).status,
    ).toBe(401);
  });

  it('is rate limited after 5 wrong passwords', async () => {
    const t = await makeApp();
    await onboardFull(t, 'limita@exemplu.ro');
    for (let i = 0; i < 5; i++) {
      await t.delete('/api/account', {
        authKey: b64u.encode(randomBytes(32)),
        confirmation: 'ȘTERG',
      });
    }
    const res = await t.delete('/api/account', {
      authKey: b64u.encode(randomBytes(32)),
      confirmation: 'ȘTERG',
    });
    expect(res.status).toBe(429);
  });

  it('never logs authKey or confirmation', async () => {
    const spy = vi.spyOn(logModule, 'log');
    const t = await makeApp();
    const a = await onboardFull(t, 'loguri@exemplu.ro');
    await t.delete('/api/account', { authKey: a.body.authKey, confirmation: 'ȘTERG' });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).not.toContain(a.body.authKey);
    expect(logged).not.toContain('ȘTERG');
  });
});
