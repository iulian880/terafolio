import { localPostgres } from '../api/local-postgres.mjs';
import { randomBytes } from 'node:crypto';
import { fork, execFileSync } from 'node:child_process';
import { createServer } from 'node:tls';
import { connect } from 'node:net';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';
const secret = () => randomBytes(32).toString('base64url');
// WebKit requires TLS for the real __Host- session cookie, even on localhost.
// Keep the ephemeral test key in memory and leave production cookie rules intact.
const tls = process.env.TERAFOLIO_WEBKIT === '1';
function testListener() {
  const pem = execFileSync(
    process.env.TERAFOLIO_OPENSSL ??
      (process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl'),
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      '-',
      '-out',
      '-',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost',
    ],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  const server = createServer({ key: pem, cert: pem }, (socket) => {
    const api = connect(8790, '127.0.0.1');
    api.on('error', () => socket.destroy());
    socket.on('error', () => api.destroy());
    socket.on('close', () => api.destroy());
    api.pipe(socket).pipe(api);
  });
  return server.listen(8791, '127.0.0.1');
}
const listener = tls ? testListener() : undefined;
const db = await localPostgres({
  databaseDir: await mkdtemp(join(tmpdir(), 'terafolio-e2e-')),
  port: tls ? 54339 : 54330,
  persistent: false,
  adminPassword: process.env.TERAFOLIO_E2E_ADMIN ?? secret(),
  appPassword: secret(),
});
const child = fork(resolve('../api/dist/main.js'), [], {
  windowsHide: true,
  env: {
    ...db.env,
    PATH: process.env.PATH,
    SYSTEMROOT: process.env.SYSTEMROOT,
    NODE_ENV: 'test',
    PORT: tls ? '8790' : '8787',
    PUBLIC_ORIGIN: tls ? 'https://localhost:8791' : 'http://localhost:8787',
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
  listener?.close();
  await db.stop();
  process.exitCode = code ?? 1;
});
