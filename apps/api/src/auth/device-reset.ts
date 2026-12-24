import { b64u, DeviceResetCompleteBody } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplDeviceResetCode, tplPasswordChanged } from '../mail/templates.js';
import { rateLimit } from '../security/rate-limit.js';
import { checkCodeTx, issueCode } from './email-codes.js';
import { verifyDekProofHash } from './recovery-code.js';
import { hashAuthKey } from './register.js';
import {
  type AppEnv,
  getRequestMeta,
  getSession,
  parseJsonBody,
  revokeSessions,
} from './session.js';

const DEVICE_RESET_LIMIT = 3;
const DEVICE_RESET_WINDOW_SEC = 60 * 60;
const DEVICE_RESET_COMPLETE_LIMIT = 10;
const DEVICE_RESET_COMPLETE_WINDOW_SEC = 15 * 60;

export function handleDeviceResetRequest(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `device-reset:${session.userId}`,
      DEVICE_RESET_LIMIT,
      DEVICE_RESET_WINDOW_SEC,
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
      'device_reset',
      now,
    );
    const rendered = tplDeviceResetCode(code);
    await deps.mailer.send({
      to: user.email,
      ...rendered,
      tag: 'device_reset_code',
    });

    return c.body(null, 204);
  };
}

type DeviceResetTxOutcome = 'ok' | 'invalid' | 'expired' | 'too_many';

export function handleDeviceResetComplete(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `device-reset-complete:${session.userId}`,
      DEVICE_RESET_COMPLETE_LIMIT,
      DEVICE_RESET_COMPLETE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, DeviceResetCompleteBody);
    const meta = getRequestMeta(c, deps.config.trustProxy);

    if (body.newKdfParams.m < deps.config.minKdfMemory) {
      throw new HttpError(400, 'invalid_input');
    }

    const rows = await deps.db
      .select({
        email: users.email,
        dekProofHash: users.dekProofHash,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }

    // Verifică `dekProof` ÎNAINTE de a consuma codul.
    if (!verifyDekProofHash(user.dekProofHash, body.dekProof)) {
      throw new HttpError(403, 'dek_proof_invalid');
    }

    const newKdfSaltBytes = Buffer.from(b64u.decode(body.newKdfSalt));

    const outcome = await deps.db.transaction<DeviceResetTxOutcome>(async (tx) => {
      const codeResult = await checkCodeTx(
        tx,
        deps.config.serverHmacSecret,
        session.userId,
        'device_reset',
        body.code,
        now,
        { consume: true },
      );

      if (codeResult === 'invalid' || codeResult === 'expired' || codeResult === 'too_many') {
        return codeResult;
      }
      if (codeResult !== 'ok') {
        return 'invalid';
      }

      // Hash-ul Argon2id rulează abia după validarea codului email (evită CPU DoS).
      const newAuthHash = await hashAuthKey(body.newAuthKey);

      await tx
        .update(users)
        .set({
          authHash: newAuthHash,
          kdfSalt: newKdfSaltBytes,
          kdfParams: body.newKdfParams,
          wrappedDekPassword: body.newWrappedDekPassword,
          updatedAt: now,
        })
        .where(eq(users.id, session.userId));

      await revokeSessions(tx, session.userId, session.id, now);
      return 'ok';
    });

    if (outcome === 'invalid') {
      throw new HttpError(400, 'invalid_code');
    }
    if (outcome === 'expired') {
      throw new HttpError(400, 'code_expired');
    }
    if (outcome === 'too_many') {
      throw new HttpError(400, 'too_many_attempts');
    }

    deps.events?.disconnectUser(session.userId, session.id.toString('hex'));

    const rendered = tplPasswordChanged(now);
    await deps.mailer.send({
      to: user.email,
      ...rendered,
      tag: 'password_changed',
    });

    await audit(deps.db, session.userId, 'resetare_dispozitiv', meta, now);

    return c.body(null, 204);
  };
}
