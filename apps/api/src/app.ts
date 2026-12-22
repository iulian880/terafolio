import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ZodError } from 'zod';
import { handleRecoveryRotate } from './auth/recovery-code.js';
import { createAuthRoutes } from './auth/routes.js';
import { registerAccountRoutes } from './account/routes.js';
import { type AppEnv, requireSession } from './auth/session.js';
import { createBlobRoutes } from './blobs/routes.js';
import type { Clock } from './clock.js';
import type { Latency } from './security/latency.js';
import type { Config } from './config.js';
import { createCounterRoutes } from './counters/routes.js';
import { registerCalendar } from './calendar/routes.js';
import { registerPortal } from './portal/routes.js';
import type { Db } from './db/client.js';
import { HttpError } from './errors.js';
import { extractSqlState, log } from './log.js';
import type { Mailer } from './mail/mailer.js';
import { limitContentLength, MAX_AUTH_BODY_BYTES } from './security/body-limit.js';
import { applySecurityHeaders, securityHeaders } from './security/headers.js';
import { requireSameOrigin } from './security/origin.js';
import { SyncEvents } from './sync/events.js';
import { SiteCounters } from './analytics.js';
import { createSyncRoutes } from './sync/routes.js';

export interface SyncEventsLike {
  publish(userId: string, lastSeq: number): void;
  subscribe(userId: string, cb: (lastSeq: number) => void): () => void;
  tryConnect(
    userId: string,
    sessionId: string,
    cb: (lastSeq: number) => void,
    close: () => void,
    excludeFromDirectory?: boolean,
  ): (() => void) | null;
  connectedSessionIds(): string[];
  disconnectSession(sessionId: string): void;
  disconnectUser(userId: string, exceptSessionId?: string): void;
}

export const noopSyncEvents: SyncEventsLike = {
  publish: () => {},
  subscribe: () => () => {},
  tryConnect: () => () => {},
  connectedSessionIds: () => [],
  disconnectSession: () => {},
  disconnectUser: () => {},
};

export type AppDeps = {
  config: Config;
  db: Db;
  mailer: Mailer;
  clock: Clock;
  events?: SyncEventsLike;
  blobQuotaBytes?: number;
  counters?: SiteCounters;
  /** Time source for anti-enumeration latency floors (default: real time). */
  latency?: Latency;
};

function isApiPath(path: string): boolean {
  return path === '/api' || path.startsWith('/api/');
}

export function createApp(deps: AppDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const resolvedDeps = {
    ...deps,
    events: deps.events ?? new SyncEvents(),
  };

  app.use('*', securityHeaders(deps.config));

  app.use('*', async (c, next) => {
    const startedAt = performance.now();
    await next();
    if (
      [
        '/api/site-event',
        '/api/presence',
        '/api/analytics/live',
        '/api/portal/guest',
        '/api/portal/owner',
        '/api/portal/replies',
        '/api/calendar/sync',
      ].includes(c.req.path)
    )
      return;
    const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
    log('http_request', {
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs,
    });
  });

  app.use('/api/*', async (c, next) => {
    await next();
    c.res.headers.set('Cache-Control', 'no-store');
  });

  app.use('/api/*', requireSameOrigin(deps.config));
  (deps.counters ?? new SiteCounters(deps)).register(app, deps);

  app.get('/api/healthz', (c) => c.json({ ok: true }, 200));

  app.use('/api/auth/*', limitContentLength(MAX_AUTH_BODY_BYTES));
  app.use('/api/recovery-code/rotate', limitContentLength(MAX_AUTH_BODY_BYTES));
  app.use('/api/counters/*', limitContentLength(MAX_AUTH_BODY_BYTES));
  app.use('/api/account', limitContentLength(MAX_AUTH_BODY_BYTES));

  app.route('/api/auth', createAuthRoutes(resolvedDeps));
  app.post(
    '/api/recovery-code/rotate',
    requireSession(resolvedDeps, 'full'),
    handleRecoveryRotate(resolvedDeps),
  );
  registerAccountRoutes(app, resolvedDeps);
  registerCalendar(app, resolvedDeps);
  registerPortal(app, resolvedDeps);
  app.route('/api/sync', createSyncRoutes(resolvedDeps));
  app.route('/api/counters', createCounterRoutes(resolvedDeps));
  app.route(
    '/api/blobs',
    createBlobRoutes(
      resolvedDeps,
      deps.blobQuotaBytes !== undefined ? { quotaBytes: deps.blobQuotaBytes } : undefined,
    ),
  );

  app.onError((err, c) => {
    let res: Response;

    if (err instanceof HttpError) {
      const body =
        err.retryAfterSec !== undefined
          ? { error: err.code, retryAfterSec: err.retryAfterSec }
          : { error: err.code };
      if (err.retryAfterSec !== undefined) {
        c.header('Retry-After', String(err.retryAfterSec));
      }
      res = c.json(body, err.status as ContentfulStatusCode);
    } else if (err instanceof ZodError) {
      res = c.json({ error: 'invalid_input' }, 400);
    } else {
      const errorName = err instanceof Error ? err.name : typeof err;
      const sqlState = extractSqlState(err);
      log('http_error', {
        method: c.req.method,
        path: c.req.path,
        errorName,
        ...(sqlState ? { sqlState } : {}),
      });
      res = c.json({ error: 'internal' }, 500);
    }

    applySecurityHeaders(res.headers, deps.config);
    if (isApiPath(c.req.path)) {
      res.headers.set('Cache-Control', 'no-store');
    }
    return res;
  });

  app.notFound((c) => {
    const res = isApiPath(c.req.path)
      ? c.json({ error: 'not_found' }, 404)
      : c.text('Not Found', 404);
    applySecurityHeaders(res.headers, deps.config);
    if (isApiPath(c.req.path)) {
      res.headers.set('Cache-Control', 'no-store');
    }
    return res;
  });

  return app;
}
