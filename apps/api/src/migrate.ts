import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, parsePostgresUrl } from './config.js';
import { runMigrations } from './db/bootstrap.js';
import { extractSqlState, log } from './log.js';

export function loadMigratorUrl(env: Record<string, string | undefined>): string {
  const errors: string[] = [];
  const migratorUrl = parsePostgresUrl('DATABASE_URL_MIGRATOR', env.DATABASE_URL_MIGRATOR, errors);
  if (errors.length > 0) {
    throw new ConfigError(errors);
  }
  return migratorUrl;
}

async function main(): Promise<void> {
  const migratorUrl = loadMigratorUrl(process.env);
  await runMigrations(migratorUrl);
  log('migrations_complete');
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isEntryPoint) {
  main().catch((err: unknown) => {
    const errorName = err instanceof Error ? err.name : typeof err;
    const sqlState = extractSqlState(err);
    log('migration_error', {
      errorName,
      ...(sqlState ? { sqlState } : {}),
    });
    process.exitCode = 1;
  });
}
