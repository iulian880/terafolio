import { LoginBody, type LoginResponse } from '@dc/shared';
import { eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import type { Db } from '../db/client.js';
import { rateLimits, users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplNewDevice } from '../mail/templates.js';
import { emailRateKey, type RateLimitResult, rateLimit } from '../security/rate-limit.js';
import { ipTrunc, normalizeEmail } from '../security/server-crypto.js';
import { verifySecondFactor } from './backup-codes.js';
import { verifyAuthKey } from './register.js';
import {
  type AppEnv,
  createSession,
  getRequestMeta,
  parseJsonBody,
  setSessionCookie,
} from './session.js';

const LOGIN_IP_LIMIT = 10;
const LOGIN_EMAIL_FAIL_LIMIT = 5;
const LOGIN_WINDOW_SEC = 15 * 60;

// Hash Argon2id fictiv cu aceiași parametri impliciți ca `hashAuthKey` (m=19456, t=2, p=1)
// folosit pentru egalizarea timpului de răspuns când contul nu există sau e dezactivat.
const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$ASpb8AqTqj/IipAV8sHmEw$ovxL20DZTn+6XJ95Oh5RSj/vYm//Y/ZsyK0vF6IpFWc';

async function checkEmailFailLimit(
  db: Db,
  key: string,
  limit: number,
  windowSec: number,
  now: Date,
): Promise<RateLimitResult> {
  const rows = await db
    .select({
      windowStart: rateLimits.windowStart,
      count: rateLimits.count,
    })
    .from(rateLimits)
    .where(eq(rateLimits.key, key))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return { ok: true, retryAfterSec: 0 };
  }

  const windowEndMs = row.windowStart.getTime() + windowSec * 1000;
  if (windowEndMs <= now.getTime()) {
    return { ok: true, retryAfterSec: 0 };
  }

  if (row.count >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil((windowEndMs - now.getTime()) / 1000));
    return { ok: false, retryAfterSec };
  }

  return { ok: true, retryAfterSec: 0 };
}

export function handleLogin(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const now = deps.clock.now();
    const meta = getRequestMeta(c, deps.config.trustProxy);

    const ipRl = await rateLimit(
      deps.db,
      `login-ip:${ipTrunc(meta.ip)}`,
      LOGIN_IP_LIMIT,
      LOGIN_WINDOW_SEC,
      now,
    );
    if (!ipRl.ok) {
      throw new HttpError(429, 'rate_limited', ipRl.retryAfterSec);
    }

    const body = await parseJsonBody(c, LoginBody);
    const email = normalizeEmail(body.email);
    const emailFailKey = emailRateKey(deps.config.serverHmacSecret, 'login-fail', email);

    const emailRl = await checkEmailFailLimit(
      deps.db,
      emailFailKey,
      LOGIN_EMAIL_FAIL_LIMIT,
      LOGIN_WINDOW_SEC,
      now,
    );
    if (!emailRl.ok) {
      throw new HttpError(429, 'rate_limited', emailRl.retryAfterSec);
    }

    const rows = await deps.db
      .select({
        id: users.id,
        email: users.email,
        authHash: users.authHash,
        wrappedDekPassword: users.wrappedDekPassword,
        totpEnabledAt: users.totpEnabledAt,
        disabledAt: users.disabledAt,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    const user = rows[0];
    if (!user || user.disabledAt !== null) {
      await verifyAuthKey(DUMMY_ARGON2_HASH, body.authKey);
      await rateLimit(deps.db, emailFailKey, LOGIN_EMAIL_FAIL_LIMIT, LOGIN_WINDOW_SEC, now);
      throw new HttpError(401, 'invalid_credentials');
    }

    const passwordOk = await verifyAuthKey(user.authHash, body.authKey);
    if (!passwordOk) {
      await rateLimit(deps.db, emailFailKey, LOGIN_EMAIL_FAIL_LIMIT, LOGIN_WINDOW_SEC, now);
      await audit(deps.db, user.id, 'login_esuat', meta, now);
      throw new HttpError(401, 'invalid_credentials');
    }

    if (user.totpEnabledAt === null) {
      const token = await createSession(deps.db, user.id, 'onboarding', meta, now);
      setSessionCookie(c, token);
      const response: LoginResponse = {
        userId: user.id,
        stage: 'onboarding',
      };
      return c.json(response, 200);
    }

    if (body.totp === undefined && body.backupCode === undefined) {
      throw new HttpError(401, 'totp_required');
    }

    const secondFactorOk = await verifySecondFactor(
      deps.db,
      deps,
      user.id,
      {
        ...(body.totp !== undefined ? { totp: body.totp } : {}),
        ...(body.backupCode !== undefined ? { backupCode: body.backupCode } : {}),
      },
      now,
    );
    if (!secondFactorOk) {
      await rateLimit(deps.db, emailFailKey, LOGIN_EMAIL_FAIL_LIMIT, LOGIN_WINDOW_SEC, now);
      await audit(deps.db, user.id, 'login_esuat', meta, now);
      throw new HttpError(401, 'invalid_credentials');
    }

    const token = await createSession(deps.db, user.id, 'full', meta, now);
    setSessionCookie(c, token);
    await audit(deps.db, user.id, 'login', meta, now);

    const rendered = tplNewDevice(now, meta.ua);
    await deps.mailer.send({
      to: user.email,
      ...rendered,
      tag: 'new_device',
    });

    const response: LoginResponse = {
      userId: user.id,
      stage: 'full',
      wrappedDekPassword: user.wrappedDekPassword,
    };
    return c.json(response, 200);
  };
}
