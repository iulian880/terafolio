import { randomBytes, randomUUID } from 'node:crypto';
import { KDF_DEFAULT, type Envelope } from '@terafolio/shared';
import pg from 'pg';
import type { Db } from '../../src/db/client.js';
import { users } from '../../src/db/schema.js';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variabila de mediu ${name} lipsește`);
  }
  return value;
}

export function makeTestEnvelope(): Envelope {
  return {
    v: 1,
    iv: randomBytes(12).toString('base64url'),
    ct: randomBytes(32).toString('base64url'),
  };
}

export async function insertUser(
  adminDb: Db,
  overrides: Partial<typeof users.$inferInsert> = {},
): Promise<string> {
  const id = overrides.id ?? randomUUID();
  await adminDb.insert(users).values({
    id,
    email: overrides.email ?? `user-${id}@example.test`,
    authHash: overrides.authHash ?? '$argon2id$v=19$m=65536,t=3,p=1$test$test',
    kdfSalt: overrides.kdfSalt ?? randomBytes(16),
    kdfParams: overrides.kdfParams ?? KDF_DEFAULT,
    wrappedDekPassword: overrides.wrappedDekPassword ?? makeTestEnvelope(),
    dekProofHash: overrides.dekProofHash ?? randomBytes(32),
    ...overrides,
  });
  return id;
}

export async function truncateAll(adminUrl: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(`
      TRUNCATE TABLE
        site_experiments,
        site_totals,
        site_flow_history,
        blobs,
        counters,
        records,
        audit_events,
        sessions,
        email_codes,
        totp_backup_codes,
        totp_reset_requests,
        rate_limits,
        users
      RESTART IDENTITY CASCADE
    `);
  } finally {
    await client.end();
  }
}
