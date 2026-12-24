import { UnlockBody, type UnlockResponse } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { users } from '../db/schema.js';
import { audit } from '../audit.js';
import { HttpError } from '../errors.js';
import { rateLimit } from '../security/rate-limit.js';
import { verifyAuthKey } from './register.js';
import { type AppEnv, getRequestMeta, getSession, parseJsonBody } from './session.js';

const UNLOCK_LIMIT = 10;
const UNLOCK_WINDOW_SEC = 15 * 60;

export function handleUnlock(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `unlock:${session.id.toString('hex')}`,
      UNLOCK_LIMIT,
      UNLOCK_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, UnlockBody);

    const rows = await deps.db
      .select({
        id: users.id,
        authHash: users.authHash,
        wrappedDekPassword: users.wrappedDekPassword,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }

    const ok = await verifyAuthKey(user.authHash, body.authKey);
    if (!ok) {
      await audit(
        deps.db,
        session.userId,
        'deblocare_esuata',
        getRequestMeta(c, deps.config.trustProxy),
        now,
      );
      throw new HttpError(401, 'invalid_credentials');
    }

    const response: UnlockResponse = {
      userId: user.id,
      wrappedDekPassword: user.wrappedDekPassword,
    };
    return c.json(response, 200);
  };
}
