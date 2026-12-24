import { b64u, type MeResponse } from '@terafolio/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { totpResetRequests, users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { isSiteOwner } from '../site-owner.js';
import { type AppEnv, clearSessionCookie, getSession, revokeSessionById } from './session.js';

export function handleMe(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);

    const userRows = await deps.db
      .select({
        id: users.id,
        email: users.email,
        createdAt: users.createdAt,
        emailVerifiedAt: users.emailVerifiedAt,
        totpEnabledAt: users.totpEnabledAt,
        recoverySetAt: users.recoverySetAt,
        kdfSalt: users.kdfSalt,
        kdfParams: users.kdfParams,
        termsVersion: users.termsVersion,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    const user = userRows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }

    const resetRows = await deps.db
      .select({
        effectiveAt: totpResetRequests.effectiveAt,
      })
      .from(totpResetRequests)
      .where(
        and(
          eq(totpResetRequests.userId, session.userId),
          isNull(totpResetRequests.cancelledAt),
          isNull(totpResetRequests.completedAt),
        ),
      )
      .orderBy(desc(totpResetRequests.requestedAt))
      .limit(1);

    const pendingReset = resetRows[0];

    const response: MeResponse = {
      ...(session.stage === 'full' && session.rememberDevice
        ? { rememberDevice: session.rememberDevice }
        : {}),
      ...(session.stage === 'full' && isSiteOwner(deps.config, user)
        ? {
            canViewAnalytics: true as const,
            ...(deps.config.analyticsRequire2fa ? { analyticsStepUp: true as const } : {}),
          }
        : {}),
      userId: user.id,
      email: user.email,
      stage: session.stage,
      emailVerified: user.emailVerifiedAt !== null,
      totpEnabled: user.totpEnabledAt !== null,
      recoverySet: user.recoverySetAt !== null,
      kdfSalt: b64u.encode(user.kdfSalt),
      kdfParams: user.kdfParams,
      pendingTotpReset: pendingReset
        ? { effectiveAt: pendingReset.effectiveAt.toISOString() }
        : null,
      termsVersion: user.termsVersion,
    };

    return c.json(response, 200);
  };
}

export function handleLogout(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    await revokeSessionById(deps.db, session.id, deps.clock.now());
    deps.events?.disconnectSession(session.id.toString('hex'));
    clearSessionCookie(c);
    return c.body(null, 204);
  };
}
