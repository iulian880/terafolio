import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

export async function bootstrapRoles(adminUrl: string, appPassword: string): Promise<void> {
  if (!appPassword || appPassword.includes('\0')) {
    throw new Error('Parola rolului trebuie să fie nevidă și să nu conțină octeți NUL');
  }

  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    const existing = await client.query<{ rolname: string }>(
      "select rolname from pg_roles where rolname = 'dc_app'",
    );
    const literalPassword = client.escapeLiteral(appPassword);

    if (existing.rowCount === 0) {
      await client.query(
        `CREATE ROLE dc_app WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${literalPassword}`,
      );
    } else {
      await client.query(
        `ALTER ROLE dc_app WITH LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD ${literalPassword}`,
      );
    }

    await client.query('GRANT USAGE ON SCHEMA public TO dc_app');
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
    const db = drizzle({ client: pool });
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
