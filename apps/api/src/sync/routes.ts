import { PullQuery, PushBody } from '@dc/shared';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { AppDeps, SyncEventsLike } from '../app.js';
import { type AppEnv, getSession, requireSession } from '../auth/session.js';
import { HttpError } from '../errors.js';
import { rateLimit } from '../security/rate-limit.js';
import { getUserLastSeq, pullChanges, pushChanges } from './service.js';

export const MAX_PUSH_BODY_BYTES = 30 * 1024 * 1024;
const PUSH_RATE_LIMIT = 600;
const PUSH_RATE_WINDOW_SEC = 60;
const SSE_PING_INTERVAL_MS = 25_000;

export type SyncRouteDeps = Omit<AppDeps, 'events'> & {
  events: SyncEventsLike;
};

export async function readLimitedText(req: Request, maxBytes: number): Promise<string> {
  const stream = req.body;
  if (!stream) {
    return '';
  }

  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, 'payload_too_large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes).toString('utf8');
}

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

    const contentLengthHeader = c.req.header('content-length');
    if (contentLengthHeader !== undefined) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_PUSH_BODY_BYTES) {
        throw new HttpError(413, 'payload_too_large');
      }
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
    const query = PullQuery.parse(c.req.query());
    const result = await pullChanges(deps.db, session.userId, query.since, query.limit);
    return c.json(result, 200);
  });

  router.get('/events', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);

    let helloSent = false;
    let pendingSeq: number | null = null;
    let onLiveEvent: ((seq: number) => void) | null = null;

    const unsubscribe = deps.events.subscribe(session.userId, (seq) => {
      if (onLiveEvent) {
        onLiveEvent(seq);
      } else if (!helloSent) {
        pendingSeq = pendingSeq === null ? seq : Math.max(pendingSeq, seq);
      }
    });

    let lastSeq: number;
    try {
      lastSeq = await getUserLastSeq(deps.db, session.userId);
    } catch (err) {
      unsubscribe();
      throw err;
    }

    return streamSSE(c, async (stream) => {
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
        if (pingTimer !== undefined) {
          clearInterval(pingTimer);
          pingTimer = undefined;
        }
        unsubscribe();
        c.req.raw.signal.removeEventListener('abort', cleanup);
        resolveDone?.();
      };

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
        if (stream.aborted || c.req.raw.signal.aborted) {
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
    });
  });

  return router;
}
