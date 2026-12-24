import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { bootstrapRoles, runMigrations } from '../../src/db/bootstrap.js';

const ADMIN_USER = 'postgres';
const ADMIN_PASSWORD = 'password';
const DB_NAME = 'terafolio_test';
const APP_PASSWORD = 'terafolio_app_test_password';

export async function setup(): Promise<() => Promise<void>> {
  return setupTestDatabase(54329);
}

export async function setupTestDatabase(port: 54329 | 54617): Promise<() => Promise<void>> {
  const databaseDir = path.join(os.tmpdir(), `terafolio-pg-test-${process.pid}-${Date.now()}`);
  const pg = new EmbeddedPostgres({
    databaseDir,
    port,
    user: ADMIN_USER,
    password: ADMIN_PASSWORD,
    persistent: false,
    onLog: () => {},
  });

  let started = false;
  try {
    await pg.initialise();
    await pg.start();
    started = true;
    await pg.createDatabase(DB_NAME);

    const adminUrl = `postgres://${ADMIN_USER}:${ADMIN_PASSWORD}@127.0.0.1:${port}/${DB_NAME}`;
    const appUrl = `postgres://terafolio_app:${APP_PASSWORD}@127.0.0.1:${port}/${DB_NAME}`;

    await bootstrapRoles(adminUrl, APP_PASSWORD);
    await runMigrations(adminUrl);

    process.env.TEST_ADMIN_URL = adminUrl;
    process.env.TEST_DATABASE_URL = appUrl;
  } catch (err) {
    if (started) {
      await pg.stop().catch(() => {});
    }
    await rm(databaseDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }

  return async () => {
    try {
      await pg.stop();
    } finally {
      await rm(databaseDir, { recursive: true, force: true }).catch(() => {});
    }
  };
}
