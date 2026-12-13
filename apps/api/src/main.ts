import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { systemClock } from './clock.js';
import { runMigrations } from './db/bootstrap.js';
import { createDb } from './db/client.js';
import { createMailer, SmtpMailer } from './mail/mailer.js';
import { startJobs } from './jobs.js';
import { mountStatic } from './static.js';
import { log } from './log.js';

async function main() {
  const config = loadConfig(process.env);
  await runMigrations(config.migratorUrl);
  const { db, pool } = createDb(config.databaseUrl);
  const mailer = createMailer(config.mail);
  const deps = { config, db, mailer, clock: systemClock };
  const app = createApp(deps);
  if (config.webDist) mountStatic(app, config.webDist);
  const server = serve(
    {
      fetch: app.fetch,
      port: config.port,
      hostname: process.env.HOST ?? '127.0.0.1',
    },
    () => log('ready', { port: config.port }),
  );
  const stop = startJobs(deps);
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    stop();
    server.close(() => {
      if (mailer instanceof SmtpMailer) mailer.close();
      void pool.end();
    });
    // SSE connections can otherwise keep the process alive indefinitely.
    setTimeout(() => {
      if ('closeAllConnections' in server) server.closeAllConnections();
    }, 3000).unref();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  process.on('message', (message) => {
    if (message === 'shutdown') shutdown();
  });
}
main().catch((err: unknown) => {
  log('startup_error', { errorName: err instanceof Error ? err.name : 'unknown' });
  process.exitCode = 1;
});
