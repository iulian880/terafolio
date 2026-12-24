import { b64u, KDF_DEFAULT, PreloginBody, type PreloginResponse } from '@terafolio/shared';
import { sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { rateLimit } from '../security/rate-limit.js';
import { hmac, ipTrunc, normalizeEmail } from '../security/server-crypto.js';
import { type AppEnv, getRequestMeta, parseJsonBody } from './session.js';

const PRELOGIN_LIMIT = 30;
const PRELOGIN_WINDOW_SEC = 15 * 60;

export function handlePrelogin(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const now = deps.clock.now();
    const meta = getRequestMeta(c, deps.config.trustProxy);
    const rl = await rateLimit(
      deps.db,
      `prelogin:${ipTrunc(meta.ip)}`,
      PRELOGIN_LIMIT,
      PRELOGIN_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, PreloginBody);
    const email = normalizeEmail(body.email);

    const rows = await deps.db
      .select({
        kdfSalt: users.kdfSalt,
        kdfParams: users.kdfParams,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    const user = rows[0];
    if (user) {
      const response: PreloginResponse = {
        kdfSalt: b64u.encode(user.kdfSalt),
        kdfParams: user.kdfParams,
      };
      return c.json(response, 200);
    }

    const syntheticSalt = hmac(deps.config.serverHmacSecret, `kdf-salt|${email}`).subarray(0, 16);
    const response: PreloginResponse = {
      kdfSalt: b64u.encode(syntheticSalt),
      kdfParams: { ...KDF_DEFAULT },
    };
    return c.json(response, 200);
  };
}
