import { localPostgres } from '../api/local-postgres.mjs';
import { randomBytes } from 'node:crypto';
import { fork } from 'node:child_process';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
const secret = () => randomBytes(32).toString('base64url');
const db = await localPostgres({
  databaseDir: await mkdtemp(join(tmpdir(), 'dc-e2e-')),
  port: 54330,
  persistent: false,
  adminPassword: process.env.DC_E2E_ADMIN ?? secret(),
  appPassword: secret(),
});
const child = fork(resolve('../api/dist/main.js'), [], {
  windowsHide: true,
  env: {
    ...db.env,
    PATH: process.env.PATH,
    SYSTEMROOT: process.env.SYSTEMROOT,
    NODE_ENV: 'production',
    PORT: '8787',
    PUBLIC_ORIGIN: 'http://localhost:8787',
    WEB_DIST: resolve('../web/dist'),
    APP_ENCRYPTION_KEY: secret(),
    SERVER_HMAC_SECRET: secret(),
    MAIL_TRANSPORT: 'file',
    MAIL_FILE_DIR: resolve('.mail'),
  },
});
for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, () => {
    if (child.connected) child.send('shutdown');
  });
child.once('exit', async (code) => {
  await db.stop();
  process.exitCode = code ?? 1;
});
