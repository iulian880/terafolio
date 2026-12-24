import { b64u, type RevokeOthersResponse, type SessionsListResponse } from '@terafolio/shared';
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import { sessions } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { type AppEnv, getRequestMeta, getSession } from '../auth/session.js';
import { rateLimit } from '../security/rate-limit.js';

const REVOKE_LIMIT = 30;
const REVOKE_WINDOW_SEC = 60;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{43}$/;

function liveSessionsOf(userId: string, now: Date) {
  return and(
    eq(sessions.userId, userId),
    isNull(sessions.revokedAt),
    gt(sessions.idleExpiresAt, now),
    gt(sessions.absoluteExpiresAt, now),
  );
}

async function limitRevokes(deps: AppDeps, userId: string, now: Date): Promise<void> {
  const rl = await rateLimit(
    deps.db,
    `session-revoke:${userId}`,
    REVOKE_LIMIT,
    REVOKE_WINDOW_SEC,
    now,
  );
  if (!rl.ok) throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
}

export function handleListSessions(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();
    const rows = await deps.db
      .select({
        id: sessions.id,
        rememberDevice: sessions.rememberDevice,
        stage: sessions.stage,
        createdAt: sessions.createdAt,
        lastSeenAt: sessions.lastSeenAt,
        ipTrunc: sessions.ipTrunc,
        userAgent: sessions.userAgent,
      })
      .from(sessions)
      .where(liveSessionsOf(session.userId, now))
      .orderBy(desc(sessions.lastSeenAt));

    const body: SessionsListResponse = {
      sessions: rows.map((row) => ({
        id: b64u.encode(row.id),
        createdAt: row.createdAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        ipTrunc: row.ipTrunc,
        userAgent: row.userAgent.slice(0, 256),
        current: row.id.equals(session.id),
        ...(row.stage === 'full' && row.rememberDevice
          ? { rememberDevice: row.rememberDevice }
          : {}),
      })),
    };
    return c.json(body, 200);
  };
}

export function handleRevokeSession(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();
    const raw = c.req.param('id') ?? '';
    if (!SESSION_ID_RE.test(raw)) throw new HttpError(404, 'not_found');
    const id = Buffer.from(raw, 'base64url');
    if (id.equals(session.id)) throw new HttpError(400, 'cannot_revoke_current');
    await limitRevokes(deps, session.userId, now);

    const revoked = await deps.db
      .update(sessions)
      .set({ revokedAt: now })
      .where(and(eq(sessions.id, id), liveSessionsOf(session.userId, now)))
      .returning({ id: sessions.id });
    if (revoked.length === 0) throw new HttpError(404, 'not_found');
    // A revoked device must stop receiving sync notifications at once.
    deps.events?.disconnectSession(id.toString('hex'));

    await audit(
      deps.db,
      session.userId,
      'sesiune_revocata',
      getRequestMeta(c, deps.config.trustProxy),
      now,
    );
    return c.body(null, 204);
  };
}

export function handleRevokeOtherSessions(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();
    await limitRevokes(deps, session.userId, now);

    const revoked = await deps.db
      .update(sessions)
      .set({ revokedAt: now })
      .where(and(liveSessionsOf(session.userId, now), ne(sessions.id, session.id)))
      .returning({ id: sessions.id });

    if (revoked.length > 0) {
      deps.events?.disconnectUser(session.userId, session.id.toString('hex'));
      await audit(
        deps.db,
        session.userId,
        'sesiuni_revocate_toate',
        getRequestMeta(c, deps.config.trustProxy),
        now,
      );
    }
    const body: RevokeOthersResponse = { revoked: revoked.length };
    return c.json(body, 200);
  };
}
