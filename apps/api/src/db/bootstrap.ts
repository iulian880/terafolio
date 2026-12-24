import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

const APP_ROLE = 'terafolio_app';
/** The same role in a database, or in a backup, from before 2026-12-24. */
const LEGACY_APP_ROLE = 'dc_app';

/** Grants, policies and the SCRAM password belong to the role, not to its name: all are kept. */
async function renameLegacyRole(db: pg.Client | pg.Pool): Promise<void> {
  const { rows } = await db.query<{ rolname: string }>(
    'select rolname from pg_roles where rolname = any($1)',
    [[APP_ROLE, LEGACY_APP_ROLE]],
  );
  if (rows.length === 1 && rows[0]?.rolname === LEGACY_APP_ROLE)
    await db.query(`ALTER ROLE ${LEGACY_APP_ROLE} RENAME TO ${APP_ROLE}`);
}

export async function bootstrapRoles(adminUrl: string, appPassword: string): Promise<void> {
  if (!appPassword || appPassword.includes('\0')) {
    throw new Error('Parola rolului trebuie să fie nevidă și să nu conțină octeți NUL');
  }

  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await renameLegacyRole(client);
    const existing = await client.query<{ rolname: string }>(
      'select rolname from pg_roles where rolname = $1',
      [APP_ROLE],
    );
    const literalPassword = client.escapeLiteral(appPassword);

    if (existing.rowCount === 0) {
      await client.query(
        `CREATE ROLE ${APP_ROLE} WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${literalPassword}`,
      );
    } else {
      await client.query(
        `ALTER ROLE ${APP_ROLE} WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${literalPassword}`,
      );
    }

    await client.query(`GRANT USAGE ON SCHEMA public TO ${APP_ROLE}`);
  } finally {
    await client.end();
  }
}

export async function runMigrations(migratorUrl: string): Promise<void> {
  const migrationsFolder = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    path.basename(path.dirname(fileURLToPath(import.meta.url))) === 'dist'
      ? '../drizzle'
      : '../../drizzle',
  );
  const pool = new pg.Pool({ connectionString: migratorUrl });
  try {
    // Before the migrations, which name the role.
    await renameLegacyRole(pool);
    const db = drizzle({ client: pool });
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
