import { createHash } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { MiddlewareHandler } from 'hono';
import type { AppDeps } from './app.js';
import { type AppEnv, getSession } from './auth/session.js';
import { users } from './db/schema.js';
import { HttpError } from './errors.js';
import type { Config } from './config.js';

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

/** Recheck the verified owner on every request after session validation. */
export function requireSiteOwner(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const [user] = await deps.db
      .select({
        id: users.id,
        email: users.email,
        createdAt: users.createdAt,
        emailVerifiedAt: users.emailVerifiedAt,
      })
      .from(users)
      .where(and(eq(users.id, getSession(c).userId), isNull(users.disabledAt)))
      .limit(1);
    if (!user || !isSiteOwner(deps.config, user)) throw new HttpError(403, 'forbidden');
    await next();
  };
}
