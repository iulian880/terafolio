import { PullQuery, PushBody } from '@terafolio/shared';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AppDeps, SyncEventsLike } from '../app.js';
import { type AppEnv, getSession, requireSession } from '../auth/session.js';
import { HttpError } from '../errors.js';
import { log } from '../log.js';
import { readLimitedText } from '../security/body-limit.js';
import { rateLimit } from '../security/rate-limit.js';
import { getUserLastSeq, pullChanges, pushChanges } from './service.js';

export { readLimitedText };

export const MAX_PUSH_BODY_BYTES = 30 * 1024 * 1024;
const PUSH_RATE_LIMIT = 600;
const PUSH_RATE_WINDOW_SEC = 60;
const PULL_RATE_LIMIT = 300;
const PULL_RATE_WINDOW_SEC = 60;
const SSE_PING_INTERVAL_MS = 25_000;
const SSE_CAP_RETRY_AFTER_SEC = 30;

export type SyncRouteDeps = Omit<AppDeps, 'events'> & {
  events: SyncEventsLike;
};

export function createSyncRoutes(deps: SyncRouteDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.post('/push', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `sync-push:${session.userId}`,
      PUSH_RATE_LIMIT,
      PUSH_RATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const rawText = await readLimitedText(c.req.raw, MAX_PUSH_BODY_BYTES);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      throw new HttpError(400, 'invalid_input');
    }

    const body = PushBody.parse(parsedJson);
    const result = await pushChanges(deps.db, deps.events, session.userId, body.changes, now);
    return c.json(result, 200);
  });

  router.get('/pull', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `sync-pull:${session.userId}`,
      PULL_RATE_LIMIT,
      PULL_RATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const query = PullQuery.parse(c.req.query());
    const result = await pullChanges(deps.db, session.userId, query.since, query.limit);
    return c.json(result, 200);
  });

  router.get('/events', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    const sessionId = session.id.toString('hex');

    let helloSent = false;
    let pendingSeq: number | null = null;
    let onLiveEvent: ((seq: number) => void) | null = null;
    let closedBeforeStart = false;
    let onClose: (() => void) | null = null;

    const unsubscribe = deps.events.tryConnect(
      session.userId,
      sessionId,
      (seq) => {
        if (onLiveEvent) {
          onLiveEvent(seq);
        } else if (!helloSent) {
          pendingSeq = pendingSeq === null ? seq : Math.max(pendingSeq, seq);
        }
      },
      () => {
        closedBeforeStart = true;
        onClose?.();
      },
      c.req.header('dnt') === '1' || c.req.header('sec-gpc') === '1',
    );

    if (!unsubscribe) {
      throw new HttpError(429, 'rate_limited', SSE_CAP_RETRY_AFTER_SEC);
    }

    let lastSeq: number;
    try {
      lastSeq = await getUserLastSeq(deps.db, session.userId);
    } catch (err) {
      unsubscribe();
      throw err;
    }

    return streamSSE(
      c,
      async (stream) => {
        let cleanedUp = false;
        let resolveDone: (() => void) | undefined;
        const done = new Promise<void>((resolve) => {
          resolveDone = resolve;
        });

        let pingTimer: ReturnType<typeof setInterval> | undefined;

        const cleanup = (): void => {
          if (cleanedUp) {
            return;
          }
          cleanedUp = true;
          onLiveEvent = null;
          onClose = null;
          if (pingTimer !== undefined) {
            clearInterval(pingTimer);
            pingTimer = undefined;
          }
          unsubscribe();
          c.req.raw.signal.removeEventListener('abort', cleanup);
          resolveDone?.();
        };

        onClose = cleanup;

        const writeSafe = async (message: { event: string; data: string }): Promise<boolean> => {
          if (cleanedUp || stream.aborted || stream.closed) {
            return false;
          }
          try {
            await stream.writeSSE(message);
            return true;
          } catch {
            cleanup();
            return false;
          }
        };

        onLiveEvent = (seq: number) => {
          if (cleanedUp || stream.aborted || stream.closed) {
            return;
          }
          if (!helloSent) {
            pendingSeq = pendingSeq === null ? seq : Math.max(pendingSeq, seq);
            return;
          }
          void writeSafe({ event: 'changed', data: String(seq) });
        };

        pingTimer = setInterval(() => {
          void writeSafe({ event: 'ping', data: '' });
        }, SSE_PING_INTERVAL_MS);
        pingTimer.unref();

        stream.onAbort(cleanup);
        c.req.raw.signal.addEventListener('abort', cleanup, { once: true });

        try {
          if (closedBeforeStart || stream.aborted || c.req.raw.signal.aborted) {
            return;
          }

          const wroteHello = await writeSafe({
            event: 'hello',
            data: String(lastSeq),
          });
          if (!wroteHello) {
            return;
          }
          helloSent = true;

          if (pendingSeq !== null && pendingSeq > lastSeq) {
            const seqToSend = pendingSeq;
            pendingSeq = null;
            const wrotePending = await writeSafe({
              event: 'changed',
              data: String(seqToSend),
            });
            if (!wrotePending) {
              return;
            }
          } else {
            pendingSeq = null;
          }

          await done;
        } finally {
          cleanup();
        }
      },
      async (err) => {
        log('sse_error', { errorName: err.name });
      },
    );
  });

  return router;
}
