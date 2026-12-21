import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { systemClock } from './clock.js';
import { runMigrations } from './db/bootstrap.js';
import { createDb } from './db/client.js';
import { createMailer, SmtpMailer } from './mail/mailer.js';
import { startJobs } from './jobs.js';
import { mountStatic } from './static.js';
import { mountDiscovery } from './discovery.js';
import { SyncEvents } from './sync/events.js';
import { log } from './log.js';
import { SiteCounters } from './analytics.js';

async function main() {
  const config = loadConfig(process.env);
  const { migratorUrl, ...runtimeConfig } = config;
  if (migratorUrl !== undefined) {
    await runMigrations(migratorUrl);
  }
  const { db, pool } = createDb(runtimeConfig.databaseUrl);
  const mailer = createMailer(runtimeConfig.mail);
  const events = new SyncEvents();
  const deps = { config: runtimeConfig, db, mailer, clock: systemClock, events };
  const counters = new SiteCounters(deps);
  const app = createApp({ ...deps, counters });
  const flush = setInterval(() => void counters.flush(), 15000);
  flush.unref();
  if (runtimeConfig.webDist) {
    mountDiscovery(app, runtimeConfig.webDist, runtimeConfig.publicOrigin);
    mountStatic(app, runtimeConfig.webDist);
  }
  const server = serve(
    {
      fetch: app.fetch,
      port: runtimeConfig.port,
      hostname: process.env.HOST ?? '127.0.0.1',
    },
    () => log('ready', { port: runtimeConfig.port }),
  );
  const stop = startJobs(deps);
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    stop();
    clearInterval(flush);
    server.close(() => {
      if (mailer instanceof SmtpMailer) mailer.close();
      void counters
        .flush()
        .then(() => counters.flush())
        .finally(() => pool.end());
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
