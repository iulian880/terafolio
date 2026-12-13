import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { extractSqlState, log } from '../log.js';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function createDb(url: string): { db: Db; pool: pg.Pool } {
  const pool = new pg.Pool({ connectionString: url });
  // node-postgres emits 'error' when the server drops an idle connection (restart, network).
  // Without a listener that would crash the process; the pool replaces the client on demand.
  pool.on('error', (error: Error & { code?: string }) =>
    log('db_pool_error', {
      errorName: error.name,
      sqlState: extractSqlState(error),
      // Field names containing 'code' are redacted; system errors (ECONNRESET…) are safe to log.
      sysError: /^E[A-Z]+$/.test(error.code ?? '') ? error.code : undefined,
    }),
  );
  const db = drizzle({ client: pool, schema });
  return { db, pool };
}

export async function withUser<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}
