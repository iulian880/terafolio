import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync, mkdirSync, watch } from 'node:fs';
import { resolve } from 'node:path';
import { localPostgres } from '../apps/api/local-postgres.mjs';
import { createServer } from '../apps/web/node_modules/vite/dist/node/index.js';

const envFile = '.env.development';
const secrets = [
  'POSTGRES_PASSWORD',
  'TERAFOLIO_APP_PASSWORD',
  'APP_ENCRYPTION_KEY',
  'SERVER_HMAC_SECRET',
];
if (!existsSync(envFile)) {
  writeFileSync(
    envFile,
    secrets.map((k) => k + '=' + randomBytes(32).toString('base64url')).join('\n') + '\n',
    { mode: 0o600, flag: 'wx' },
  );
}
process.loadEnvFile(envFile);
if (secrets.some((k) => !process.env[k])) throw new Error('Lipsesc chei în .env.development');
mkdirSync('.data/mail', { recursive: true, mode: 0o700 });
const db = await localPostgres({
  databaseDir: resolve('.data/pg'),
  port: 54320,
  persistent: true,
  adminPassword: process.env.POSTGRES_PASSWORD,
  appPassword: process.env.TERAFOLIO_APP_PASSWORD,
});
const mailWatch = watch('.data/mail', (event, name) => {
  if (event === 'rename' && name?.endsWith('.json'))
    console.log('Email salvat: .data/mail/' + name);
});
const web = await createServer({
  root: resolve('apps/web'),
  server: { port: 5173, strictPort: true },
});
const api = spawn(process.execPath, ['--watch', '--import', 'tsx', 'src/main.ts'], {
  cwd: resolve('apps/api'),
  windowsHide: true,
  stdio: 'inherit',
  env: {
    ...process.env,
    ...db.env,
    NODE_ENV: 'development',
    PORT: '8787',
    HOST: '127.0.0.1',
    PUBLIC_ORIGIN: 'http://localhost:5173',
    WEB_DIST: '',
    MAIL_TRANSPORT: 'file',
    MAIL_FILE_DIR: resolve('.data/mail'),
    MIN_KDF_MEMORY: '65536',
  },
});
let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  mailWatch.close();
  api.kill();
  await web.close();
  await db.stop();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
api.once('exit', shutdown);
try {
  await web.listen();
  web.printUrls();
} catch (error) {
  await shutdown();
  throw error;
}
