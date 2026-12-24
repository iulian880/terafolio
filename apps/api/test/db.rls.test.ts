import { randomBytes, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapRoles } from '../src/db/bootstrap.js';
import { createDb, withUser } from '../src/db/client.js';
import { auditEvents, emailCodes, records, sessions, users } from '../src/db/schema.js';
import { insertUser, makeTestEnvelope, requireEnv, truncateAll } from './helpers/db.js';

async function expectPgError(
  promise: Promise<unknown>,
  expected: { code: string; message: RegExp },
): Promise<void> {
  let caught: unknown;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(Error);
  const root =
    caught instanceof Error && caught.cause instanceof Error
      ? (caught.cause as Error & { code?: string })
      : (caught as Error & { code?: string });
  expect(root.code).toBe(expected.code);
  expect(root.message).toMatch(expected.message);
}

describe('Postgres schema, RLS & case-insensitive email uniqueness', () => {
  const appUrl = requireEnv('TEST_DATABASE_URL');
  const adminUrl = requireEnv('TEST_ADMIN_URL');
  const appConn = createDb(appUrl);
  const adminConn = createDb(adminUrl);

  beforeEach(async () => {
    await truncateAll(adminUrl);
  });

  afterAll(async () => {
    await appConn.pool.end();
    await adminConn.pool.end();
  });

  it('records are invisible across users under RLS', async () => {
    const a = await insertUser(adminConn.db);
    const b = await insertUser(adminConn.db);
    const env = makeTestEnvelope();

    await withUser(appConn.db, a, (tx) =>
      tx.insert(records).values({
        userId: a,
        id: randomUUID(),
        seq: 1,
        envelope: env,
        deleted: false,
        size: 10,
      }),
    );

    expect(await withUser(appConn.db, b, (tx) => tx.select().from(records))).toHaveLength(0);
    expect(await withUser(appConn.db, a, (tx) => tx.select().from(records))).toHaveLength(1);
  });

  it('insert with foreign user_id is rejected by WITH CHECK', async () => {
    const a = await insertUser(adminConn.db);
    const b = await insertUser(adminConn.db);
    const env = makeTestEnvelope();

    await expectPgError(
      withUser(appConn.db, a, (tx) =>
        tx.insert(records).values({
          userId: b,
          id: randomUUID(),
          seq: 1,
          envelope: env,
          deleted: false,
          size: 10,
        }),
      ),
      { code: '42501', message: /row-level security/ },
    );
  });

  it('without app.user_id no rows are visible', async () => {
    const a = await insertUser(adminConn.db);
    const env = makeTestEnvelope();

    await withUser(appConn.db, a, (tx) =>
      tx.insert(records).values({
        userId: a,
        id: randomUUID(),
        seq: 1,
        envelope: env,
        deleted: false,
        size: 10,
      }),
    );

    const rows = await appConn.db.select().from(records);
    expect(rows).toEqual([]);
  });

  it('terafolio_app cannot bypass RLS and RLS is enabled + forced on records and audit_events', async () => {
    const roleRes = await appConn.pool.query<{ rolbypassrls: boolean; rolsuper: boolean }>(
      "select rolbypassrls, rolsuper from pg_roles where rolname = 'terafolio_app'",
    );
    expect(roleRes.rows).toHaveLength(1);
    expect(roleRes.rows[0]?.rolbypassrls).toBe(false);
    expect(roleRes.rows[0]?.rolsuper).toBe(false);

    const rlsRes = await adminConn.pool.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      "select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in ('records', 'audit_events') order by relname",
    );
    expect(rlsRes.rows).toEqual([
      { relname: 'audit_events', relrowsecurity: true, relforcerowsecurity: true },
      { relname: 'records', relrowsecurity: true, relforcerowsecurity: true },
    ]);
  });

  it('audit_events are invisible across users and reject foreign inserts under RLS', async () => {
    const a = await insertUser(adminConn.db);
    const b = await insertUser(adminConn.db);
    const now = new Date();

    await withUser(appConn.db, a, (tx) =>
      tx.insert(auditEvents).values({
        id: randomUUID(),
        userId: a,
        type: 'login',
        createdAt: now,
        ipTrunc: '192.0.2.0',
        userAgent: 'vitest',
      }),
    );

    expect(await withUser(appConn.db, a, (tx) => tx.select().from(auditEvents))).toHaveLength(1);
    expect(await withUser(appConn.db, b, (tx) => tx.select().from(auditEvents))).toHaveLength(0);
    expect(await appConn.db.select().from(auditEvents)).toEqual([]);

    await expectPgError(
      withUser(appConn.db, a, (tx) =>
        tx.insert(auditEvents).values({
          id: randomUUID(),
          userId: b,
          type: 'login',
          createdAt: now,
          ipTrunc: '192.0.2.0',
          userAgent: 'vitest',
        }),
      ),
      { code: '42501', message: /row-level security/ },
    );
  });

  it('users.email enforces case-insensitive uniqueness', async () => {
    await insertUser(adminConn.db, { email: 'Terapeut@Exemplu.ro' });

    await expectPgError(insertUser(adminConn.db, { email: 'terapeut@exemplu.ro' }), {
      code: '23505',
      message: /users_email_lower_idx/,
    });

    const countRes = await adminConn.db.select({ count: sql<number>`count(*)::int` }).from(users);
    expect(countRes[0]?.count).toBe(1);
  });

  it('sessions.stage and email_codes.purpose enforce CHECK constraints', async () => {
    const userId = await insertUser(adminConn.db);
    const now = new Date();

    await expectPgError(
      appConn.db.insert(sessions).values({
        id: randomBytes(32),
        userId,
        stage: 'invalid' as 'full',
        createdAt: now,
        lastSeenAt: now,
        idleExpiresAt: now,
        absoluteExpiresAt: now,
        ipTrunc: '192.0.2.0',
        userAgent: 'vitest',
      }),
      { code: '23514', message: /sessions_stage_check/ },
    );

    await expectPgError(
      appConn.db.insert(emailCodes).values({
        id: randomUUID(),
        userId,
        purpose: 'invalid' as 'verify',
        codeHash: randomBytes(32),
        expiresAt: now,
      }),
      { code: '23514', message: /email_codes_purpose_check/ },
    );
  });

  it('bootstrapRoles is idempotent and rejects empty or NUL passwords', async () => {
    await expect(bootstrapRoles(adminUrl, 'terafolio_app_test_password')).resolves.toBeUndefined();
    await expect(bootstrapRoles(adminUrl, '')).rejects.toThrow(/nevidă/);
    await expect(bootstrapRoles(adminUrl, 'bad\0pass')).rejects.toThrow(/NUL/);
  });
});
