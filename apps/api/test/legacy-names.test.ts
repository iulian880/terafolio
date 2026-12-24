import { randomBytes, randomUUID } from 'node:crypto';
import { b64u, MAX_LOGO_BYTES } from '@terafolio/shared';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { createSession } from '../src/auth/session.js';
import { bootstrapRoles, runMigrations } from '../src/db/bootstrap.js';
import { insertUser, requireEnv } from './helpers/db.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

// Before 2026-12-24 the product used other internal names (docs/redenumire-terafolio.md).
// These are what an installed app, a signed-in browser or an older database still hold.
const OLD_COOKIE = '__Host-dc_session';
const NEW_COOKIE = '__Host-terafolio_session';

let t: TestApp;
afterEach(() => t?.close());

async function signedIn(remember?: 'always' | '30') {
  t = await createTestApp();
  const userId = await insertUser(t.db, { emailVerifiedAt: new Date() });
  const meta = { ip: '127.0.0.1', ua: 'test' };
  const token = await createSession(t.db, userId, 'full', meta, t.clock.now(), remember);
  return { userId, token, old: { Cookie: `${OLD_COOKIE}=${token}` } };
}
const written = (res: Response, name: string) =>
  res.headers.getSetCookie().filter((cookie) => cookie.startsWith(name + '='));

describe('a browser signed in before the rename', () => {
  it('stays signed in, and moves to the new cookie when the session is renewed', async () => {
    const { token, old } = await signedIn('always');
    const res = await t.get('/api/auth/me', old);
    expect(res.status).toBe(200);
    // Same token: the device shortcut is derived from it.
    expect(written(res, NEW_COOKIE)).toEqual([
      `${NEW_COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=31536000`,
    ]);
    expect(written(res, OLD_COOKIE)).toEqual([
      `${OLD_COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`,
    ]);
  });

  it('keeps an unrenewed session as it is, without touching its expiry', async () => {
    const { old } = await signedIn('30');
    const res = await t.get('/api/auth/me', old);
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('opens the device shortcut with the same salt under either name', async () => {
    const { token, old } = await signedIn('always');
    const before = await t.post('/api/auth/unlock/device', {}, old);
    const after = await t.post('/api/auth/unlock/device', {}, { Cookie: `${NEW_COOKIE}=${token}` });
    expect(before.status).toBe(200);
    expect(await after.json()).toEqual(await before.json());
  });

  it('signs out completely: neither cookie is left and the session is revoked', async () => {
    const { old } = await signedIn();
    const res = await t.post('/api/auth/logout', undefined, old);
    expect(res.ok).toBe(true);
    for (const name of [OLD_COOKIE, NEW_COOKIE])
      expect(written(res, name)).toEqual([expect.stringContaining('Max-Age=0')]);
    expect((await t.get('/api/auth/me', old)).status).toBe(401);
  });

  it('prefers the new cookie and never mentions the old one to other browsers', async () => {
    const { token } = await signedIn('always');
    const Cookie = `${OLD_COOKIE}=stale; ${NEW_COOKIE}=${token}`;
    expect((await t.get('/api/auth/me', { Cookie })).status).toBe(200);
    const res = await t.get('/api/auth/me', { Cookie: `${NEW_COOKIE}=${token}` });
    expect(written(res, OLD_COOKIE)).toEqual([]);
  });
});

describe('an installed app that has not been updated yet', () => {
  it('still says whose data it holds, and is refused after an account switch', async () => {
    const { userId, old } = await signedIn();
    const pull = '/api/sync/pull?since=0';
    expect((await t.get(pull, { ...old, 'X-DC-User': userId })).status).toBe(200);
    expect((await t.get(pull, { ...old, 'X-DC-User': randomUUID() })).status).toBe(401);
    // These two require the header.
    const replies = '/api/portal/replies';
    expect((await t.get(replies, old)).status).toBe(403);
    expect((await t.get(replies, { ...old, 'X-DC-User': userId })).status).toBe(200);
    const sync = await t.post('/api/calendar/sync', {}, { ...old, 'X-DC-User': userId });
    expect(sync.status).toBe(400);
  });

  it('uploads and downloads documents', async () => {
    const { old } = await signedIn();
    const path = '/api/blobs/' + randomUUID();
    const iv = b64u.encode(randomBytes(12));
    const put = (size: number, kind: string) =>
      t.put(path, randomBytes(size), { ...old, 'X-DC-Blob-IV': iv, 'X-DC-Blob-Kind': kind });
    expect((await put(MAX_LOGO_BYTES + 17, 'logo')).status).toBe(413);
    expect((await put(64, 'logo')).status).toBe(200);
    const res = await t.get(path, old);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-DC-Blob-IV')).toBe(iv);
    expect(res.headers.get('X-Terafolio-Blob-IV')).toBe(iv);
  });
});

describe('a database created before the rename', () => {
  const adminUrl = requireEnv('TEST_ADMIN_URL');
  const appUrl = requireEnv('TEST_DATABASE_URL');
  async function query<T extends pg.QueryResultRow>(url: string, sql: string) {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      return (await client.query<T>(sql)).rows;
    } finally {
      await client.end();
    }
  }
  const roles = () =>
    query<{ rolname: string }>(
      adminUrl,
      "select rolname from pg_roles where rolname in ('dc_app', 'terafolio_app')",
    );
  const access = () =>
    query(
      adminUrl,
      `select (select json_agg(p order by tablename, policyname) from pg_policies p) as policies,
              (select json_agg(g order by table_name, privilege_type)
                 from information_schema.role_table_grants g where grantee = 'terafolio_app') as grants`,
    );
  afterEach(async () => {
    // Every other test file connects under the new name.
    if ((await roles()).some((role) => role.rolname === 'dc_app'))
      await query(adminUrl, 'ALTER ROLE dc_app RENAME TO terafolio_app');
  });

  it.each([
    ['the migrations', () => runMigrations(adminUrl)],
    ['the local setup', () => bootstrapRoles(adminUrl, 'terafolio_app_test_password')],
  ])('has its role renamed by %s, with the same password, grants and policies', async (_, run) => {
    const before = await access();
    expect(JSON.stringify(before)).toContain('terafolio_app');
    await query(adminUrl, 'ALTER ROLE terafolio_app RENAME TO dc_app');
    await expect(query(appUrl, 'select 1')).rejects.toThrow();
    await run();
    expect(await roles()).toEqual([{ rolname: 'terafolio_app' }]);
    expect(await access()).toEqual(before);
    expect(await query(appUrl, 'select current_user::text as name')).toEqual([
      { name: 'terafolio_app' },
    ]);
    await run();
    expect(await roles()).toHaveLength(1);
  });
});
