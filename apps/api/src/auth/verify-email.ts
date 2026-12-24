import { VerifyEmailBody } from '@terafolio/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplVerify } from '../mail/templates.js';
import { rateLimit } from '../security/rate-limit.js';
import { checkCode, issueCode } from './email-codes.js';
import {
  type AppEnv,
  getSession,
  parseJsonBody,
  upgradeSession,
  rememberAfterSetup,
  revokeSessions,
} from './session.js';

const VERIFY_EMAIL_LIMIT = 10;
const VERIFY_EMAIL_WINDOW_SEC = 15 * 60;
const VERIFY_RESEND_LIMIT = 3;
const VERIFY_RESEND_WINDOW_SEC = 60 * 60;

export function handleVerifyEmail(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `verify-email:${session.userId}`,
      VERIFY_EMAIL_LIMIT,
      VERIFY_EMAIL_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, VerifyEmailBody);

    const result = await checkCode(
      deps.db,
      deps.config.serverHmacSecret,
      session.userId,
      'verify',
      body.code,
      now,
      { consume: true },
    );

    if (result === 'invalid') {
      throw new HttpError(400, 'invalid_code');
    }
    if (result === 'expired') {
      throw new HttpError(400, 'code_expired');
    }
    if (result === 'too_many') {
      throw new HttpError(400, 'too_many_attempts');
    }

    await deps.db.transaction(async (tx) => {
      const [verified] = await tx
        .update(users)
        .set({ emailVerifiedAt: now, updatedAt: now, passwordOnly: body.skipTotp === true })
        .where(
          and(
            eq(users.id, session.userId),
            isNull(users.emailVerifiedAt),
            isNull(users.totpEnabledAt),
          ),
        )
        .returning({ id: users.id });
      if (body.skipTotp) {
        if (!verified) throw new HttpError(403, 'forbidden');
        await revokeSessions(tx, session.userId, session.id, now);
        await upgradeSession(tx, session, now);
      }
    });
    if (body.skipTotp) rememberAfterSetup(c, session);

    return c.json({ ok: true }, 200);
  };
}

export function handleVerifyEmailResend(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `verify-resend:${session.userId}`,
      VERIFY_RESEND_LIMIT,
      VERIFY_RESEND_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const rows = await deps.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }

    const code = await issueCode(
      deps.db,
      deps.config.serverHmacSecret,
      session.userId,
      'verify',
      now,
    );
    const rendered = tplVerify(code);
    await deps.mailer.send({
      to: user.email,
      ...rendered,
      tag: 'verify',
    });

    return c.body(null, 204);
  };
}
