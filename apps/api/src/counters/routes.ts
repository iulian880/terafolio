import {
  CounterEnsureBody,
  type CounterEnsureResponse,
  CounterNameSchema,
  type CounterNextResponse,
  CounterReleaseBody,
  type CounterReleaseResponse,
} from '@terafolio/shared';
import { Hono } from 'hono';
import type { AppDeps } from '../app.js';
import { type AppEnv, getSession, parseJsonBody, requireSession } from '../auth/session.js';
import { HttpError } from '../errors.js';
import { rateLimit } from '../security/rate-limit.js';
import { ensureCounter, nextCounter, releaseProtocolCounter } from './service.js';

const COUNTERS_RATE_LIMIT = 120;
const COUNTERS_RATE_WINDOW_SEC = 60;

export function createCounterRoutes(deps: AppDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.post('/:name/next', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `counters:${session.userId}`,
      COUNTERS_RATE_LIMIT,
      COUNTERS_RATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const parsedName = CounterNameSchema.safeParse(c.req.param('name'));
    if (!parsedName.success) {
      throw new HttpError(400, 'invalid_input');
    }

    const body: CounterNextResponse = await nextCounter(deps.db, session.userId, parsedName.data);
    return c.json(body, 200);
  });

  router.post('/:name/ensure', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `counters:${session.userId}`,
      COUNTERS_RATE_LIMIT,
      COUNTERS_RATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const parsedName = CounterNameSchema.safeParse(c.req.param('name'));
    if (!parsedName.success) {
      throw new HttpError(400, 'invalid_input');
    }
    const parsed = await parseJsonBody(c, CounterEnsureBody);
    const body: CounterEnsureResponse = await ensureCounter(
      deps.db,
      session.userId,
      parsedName.data,
      parsed.atLeast,
    );
    return c.json(body, 200);
  });

  router.post('/protocol/release', requireSession(deps, 'full'), async (c) => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `counters:${session.userId}`,
      COUNTERS_RATE_LIMIT,
      COUNTERS_RATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const parsed = await parseJsonBody(c, CounterReleaseBody);
    const result: CounterReleaseResponse = await releaseProtocolCounter(
      deps.db,
      session.userId,
      parsed.value,
      parsed.allocationId,
    );
    return c.json(result, 200);
  });

  return router;
}
