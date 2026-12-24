import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { bootstrapRoles } from './dist/db/bootstrap.js';

export async function localPostgres({ databaseDir, port, persistent, adminPassword, appPassword }) {
  const pg = new EmbeddedPostgres({
    databaseDir,
    port,
    user: 'postgres',
    password: adminPassword,
    authMethod: 'scram-sha-256',
    persistent,
    onLog: () => {},
  });
  if (!existsSync(join(databaseDir, 'PG_VERSION'))) await pg.initialise();
  await pg.start();
  try {
    const url = (user, password) =>
      'postgresql://' +
      user +
      ':' +
      encodeURIComponent(password) +
      '@127.0.0.1:' +
      port +
      '/postgres';
    const adminUrl = url('postgres', adminPassword);
    await bootstrapRoles(adminUrl, appPassword);
    return {
      env: { DATABASE_URL_MIGRATOR: adminUrl, DATABASE_URL: url('terafolio_app', appPassword) },
      stop: () => pg.stop(),
    };
  } catch (error) {
    await pg.stop();
    throw error;
  }
}
