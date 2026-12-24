import { createHash } from 'node:crypto';
import { AdminFactor, type AdminAccess } from '@terafolio/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { AppDeps } from './app.js';
import { audit } from './audit.js';
import { verifySecondFactor } from './auth/backup-codes.js';
import {
  type AppEnv,
  getSession,
  requireSession,
  parseJsonBody,
  getRequestMeta,
} from './auth/session.js';
import { sessions, users } from './db/schema.js';
import { HttpError } from './errors.js';
import type { Config } from './config.js';
import { rateLimit } from './security/rate-limit.js';

const ACCESS_MS = 15 * 60 * 1000;

// Pin an existing, verified account (including its creation time). A later registration
// with the same email, or even the same client-generated UUID, must not inherit access.
export function isSiteOwner(
  config: Config,
  user: { id: string; email: string; createdAt: Date; emailVerifiedAt: Date | null },
) {
  if (!config.analyticsOwner || !user.emailVerifiedAt) return false;
  const identity = [user.id, user.createdAt.getTime(), user.email.toLowerCase()].join(':');
  return createHash('sha256').update(identity).digest('hex') === config.analyticsOwner;
}

/** Both the identity and the factor must still be valid on each privileged request. */
async function ownerAccess(c: Context<AppEnv>, deps: AppDeps): Promise<AdminAccess> {
  const session = getSession(c);
  const [user] = await deps.db
    .select({
      id: users.id,
      email: users.email,
      createdAt: users.createdAt,
      emailVerifiedAt: users.emailVerifiedAt,
      totpEnabledAt: users.totpEnabledAt,
    })
    .from(users)
    .where(and(eq(users.id, session.userId), isNull(users.disabledAt)))
    .limit(1);
  if (session.stage !== 'full' || !user || !isSiteOwner(deps.config, user))
    throw new HttpError(403, 'forbidden');
  if (!deps.config.analyticsRequire2fa) return { status: 'granted', validForMs: ACCESS_MS };
  if (!user.totpEnabledAt) return { status: 'enroll' };
  if (session.adminVerifiedAt && session.adminVerifiedAt >= user.totpEnabledAt) {
    const age = deps.clock.now().getTime() - session.adminVerifiedAt.getTime();
    if (age >= 0 && age < ACCESS_MS) return { status: 'granted', validForMs: ACCESS_MS - age };
  }
  return { status: 'verify' };
}

export function requireSiteOwner(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if ((await ownerAccess(c, deps)).status !== 'granted')
      throw new HttpError(403, 'totp_required');
    await next();
  };
}

export function registerAdminAccess(app: Hono<AppEnv>, deps: AppDeps) {
  app.get('/api/admin/access', requireSession(deps, 'full', { passive: true }), async (c) =>
    c.json(await ownerAccess(c, deps)),
  );
  app.post('/api/admin/access', requireSession(deps, 'full'), async (c) => {
    const access = await ownerAccess(c, deps);
    // A concurrent tab may already have verified this session. Never consume a
    // recovery code unnecessarily, or extend the window by polling.
    if (access.status !== 'verify') return c.json(access);
    const session = getSession(c);
    const now = deps.clock.now();
    const limit = await rateLimit(deps.db, 'admin-factor:' + session.userId, 5, 15 * 60, now);
    if (!limit.ok) throw new HttpError(429, 'rate_limited', limit.retryAfterSec);
    const body = await parseJsonBody(c, AdminFactor, 512);
    if (!(await verifySecondFactor(deps.db, deps, session.userId, body, now))) {
      await audit(
        deps.db,
        session.userId,
        '2fa_verificare_esuata',
        getRequestMeta(c, deps.config.trustProxy),
        now,
      );
      throw new HttpError(401, 'invalid_credentials');
    }
    const [updated] = await deps.db
      .update(sessions)
      .set({ adminVerifiedAt: now })
      .where(
        and(
          eq(sessions.id, session.id),
          eq(sessions.userId, session.userId),
          eq(sessions.stage, 'full'),
          isNull(sessions.revokedAt),
        ),
      )
      .returning({ id: sessions.id });
    if (!updated) throw new HttpError(401, 'unauthorized');
    return c.json({ status: 'granted', validForMs: ACCESS_MS } satisfies AdminAccess);
  });
}
