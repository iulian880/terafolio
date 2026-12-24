import { DEFAULT_EXPERIMENTS, Experiments, FeedbackVote } from '@terafolio/shared';
import { eq, sql } from 'drizzle-orm';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { AppDeps } from './app.js';
import { type AppEnv, getSession, parseJsonBody, requireSession } from './auth/session.js';
import { siteExperiments, siteTotals } from './db/schema.js';
import { HttpError } from './errors.js';
import { rateLimit } from './security/rate-limit.js';
import { hmac } from './security/server-crypto.js';

const fields = {
  revision: siteExperiments.revision,
  feedbackPercent: siteExperiments.feedbackPercent,
  lineChart: siteExperiments.lineChart,
};

export async function experiments(deps: AppDeps): Promise<Experiments> {
  const [settings] = await deps.db
    .select(fields)
    .from(siteExperiments)
    .where(eq(siteExperiments.id, 1));
  return settings ?? DEFAULT_EXPERIMENTS;
}

// Stable for this account on all devices. The assignment never leaves this process.
export function feedbackBucket(secret: Uint8Array, userId: string) {
  return Math.floor(
    (hmac(secret, 'experiment:feedback:' + userId).readUInt32BE(0) * 100) / 2 ** 32,
  );
}

async function available(c: Context<AppEnv>, deps: AppDeps) {
  if (!deps.config.analyticsOwner || c.req.header('dnt') === '1' || c.req.header('sec-gpc') === '1')
    return false;
  const flags = await experiments(deps);
  return feedbackBucket(deps.config.serverHmacSecret, getSession(c).userId) < flags.feedbackPercent;
}

export function registerExperiments(
  app: Hono<AppEnv>,
  deps: AppDeps,
  requireOwner: MiddlewareHandler<AppEnv>,
  today: () => string,
) {
  const passive = requireSession(deps, 'full', { passive: true });
  app.post('/api/admin/experiments', requireSession(deps, 'full'), requireOwner, async (c) => {
    const body = await parseJsonBody(c, Experiments, 512);
    const next = { ...body, revision: body.revision + 1 };
    // Two tabs may edit the same rollout. Never replace a newer decision.
    const [saved] =
      body.revision === 0
        ? await deps.db
            .insert(siteExperiments)
            .values({ id: 1, ...next })
            .onConflictDoNothing()
            .returning(fields)
        : await deps.db
            .update(siteExperiments)
            .set(next)
            .where(eq(siteExperiments.revision, body.revision))
            .returning(fields);
    if (!saved) throw new HttpError(409, 'conflict');
    return c.json(saved);
  });
  app.get('/api/feedback', passive, async (c) => c.json({ available: await available(c, deps) }));
  app.post('/api/feedback', passive, async (c) => {
    if (!(await available(c, deps))) throw new HttpError(403, 'forbidden');
    const { topic } = await parseJsonBody(c, FeedbackVote, 256);
    // One generic rate limit independent of the topic. No link from a vote to the account.
    await deps.db.transaction(async (tx) => {
      const limit = await rateLimit(
        tx,
        'feedback:' + getSession(c).userId,
        1,
        86400,
        deps.clock.now(),
      );
      if (!limit.ok) throw new HttpError(429, 'rate_limited', limit.retryAfterSec);
      await tx
        .insert(siteTotals)
        .values({ day: today(), metric: 'vote_' + topic, total: 1 })
        .onConflictDoUpdate({
          target: [siteTotals.day, siteTotals.metric],
          set: { total: sql`${siteTotals.total} + 1` },
        });
    });
    return c.body(null, 204);
  });
}
