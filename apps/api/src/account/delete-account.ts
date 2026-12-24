import { DeleteAccountRequestSchema, isDeleteConfirmation } from '@terafolio/shared';
import { eq, like } from 'drizzle-orm';
import type { Context } from 'hono';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { verifyAuthKey } from '../auth/register.js';
import {
  type AppEnv,
  clearSessionCookie,
  getSession,
  parseJsonBody,
  SESSION_ABSOLUTE_TTL_MS,
} from '../auth/session.js';
import { deletedSessions, rateLimits, sessions, users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { rateLimit } from '../security/rate-limit.js';

const DELETE_LIMIT = 5;
const DELETE_WINDOW_SEC = 15 * 60;

/** Same shape as the shared contract, but the confirmation word is checked separately for a precise error. */
const DeleteAccountBody = DeleteAccountRequestSchema.extend({ confirmation: z.string().max(32) });

export function handleDeleteAccount(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `account-delete:${session.userId}`,
      DELETE_LIMIT,
      DELETE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) throw new HttpError(429, 'rate_limited', rl.retryAfterSec);

    const body = await parseJsonBody(c, DeleteAccountBody);
    if (!isDeleteConfirmation(body.confirmation)) throw new HttpError(400, 'invalid_confirmation');

    const rows = await deps.db
      .select({ authHash: users.authHash })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    const user = rows[0];
    if (!user) throw new HttpError(401, 'unauthorized');
    if (!(await verifyAuthKey(user.authHash, body.authKey))) {
      throw new HttpError(401, 'invalid_credentials');
    }

    const tombstoneUntil = new Date(now.getTime() + SESSION_ABSOLUTE_TTL_MS);
    await deps.db.transaction(async (tx) => {
      const ids = await tx
        .select({ id: sessions.id, absoluteExpiresAt: sessions.absoluteExpiresAt })
        .from(sessions)
        .where(eq(sessions.userId, session.userId));
      if (ids.length > 0) {
        await tx
          .insert(deletedSessions)
          .values(
            ids.map((row) => ({
              id: row.id,
              expiresAt:
                row.absoluteExpiresAt > tombstoneUntil ? row.absoluteExpiresAt : tombstoneUntil,
            })),
          )
          .onConflictDoNothing();
      }
      // ON DELETE CASCADE removes records, blobs, counters, sessions, codes, audit and 2FA rows.
      await tx.delete(users).where(eq(users.id, session.userId));
      await tx.delete(rateLimits).where(like(rateLimits.key, `%:${session.userId}`));
    });

    deps.events?.disconnectUser(session.userId);
    clearSessionCookie(c);
    return c.body(null, 204);
  };
}
