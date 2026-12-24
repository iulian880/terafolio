import {
  b64u,
  RecoveryCompleteBody,
  RecoveryRequestBody,
  RecoveryStartBody,
  type RecoveryStartResponse,
} from '@terafolio/shared';
import { eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplPasswordChanged, tplRecoveryCode, tplRecoveryKit } from '../mail/templates.js';
import {
  ENUMERATION_FLOOR_MS,
  realLatency,
  sendMailInBackground,
  withLatencyFloor,
} from '../security/latency.js';
import { emailRateKey, rateLimit } from '../security/rate-limit.js';
import { ipTrunc, normalizeEmail, sha256 } from '../security/server-crypto.js';
import { verifySecondFactor } from './backup-codes.js';
import { checkCode, checkCodeTx, issueCode, markCodeVerified } from './email-codes.js';
import { verifyDekProofHash } from './recovery-code.js';
import { hashAuthKey } from './register.js';
import {
  type AppEnv,
  createSession,
  getRequestMeta,
  parseJsonBody,
  revokeSessions,
  type SessionStage,
  setSessionCookie,
} from './session.js';

const RECOVERY_REQ_LIMIT = 3;
const RECOVERY_REQ_WINDOW_SEC = 60 * 60;
const RECOVERY_REQ_IP_LIMIT = 10;
const RECOVERY_REQ_IP_WINDOW_SEC = 15 * 60;
const RECOVERY_START_IP_LIMIT = 15;
const RECOVERY_START_EMAIL_LIMIT = 10;
const RECOVERY_COMPLETE_IP_LIMIT = 15;
const RECOVERY_COMPLETE_EMAIL_LIMIT = 10;
const RECOVERY_STEP_WINDOW_SEC = 15 * 60;

export function handleRecoveryRequest(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const now = deps.clock.now();
    const meta = getRequestMeta(c, deps.config.trustProxy);
    const body = await parseJsonBody(c, RecoveryRequestBody);
    const email = normalizeEmail(body.email);

    await withLatencyFloor(deps.latency ?? realLatency, ENUMERATION_FLOOR_MS, async () => {
      const ipRl = await rateLimit(
        deps.db,
        `recovery-req-ip:${ipTrunc(meta.ip)}`,
        RECOVERY_REQ_IP_LIMIT,
        RECOVERY_REQ_IP_WINDOW_SEC,
        now,
      );

      if (ipRl.ok) {
        const rl = await rateLimit(
          deps.db,
          emailRateKey(deps.config.serverHmacSecret, 'recovery-req', email),
          RECOVERY_REQ_LIMIT,
          RECOVERY_REQ_WINDOW_SEC,
          now,
        );

        if (rl.ok) {
          const rows = await deps.db
            .select({
              id: users.id,
              email: users.email,
              emailVerifiedAt: users.emailVerifiedAt,
              recoverySetAt: users.recoverySetAt,
              disabledAt: users.disabledAt,
            })
            .from(users)
            .where(sql`lower(${users.email}) = ${email}`)
            .limit(1);

          const user = rows[0];
          if (
            user &&
            user.emailVerifiedAt !== null &&
            user.recoverySetAt !== null &&
            user.disabledAt === null
          ) {
            const code = await issueCode(
              deps.db,
              deps.config.serverHmacSecret,
              user.id,
              'recovery',
              now,
            );
            const rendered = tplRecoveryCode(code);
            sendMailInBackground(
              deps.mailer,
              { to: user.email, ...rendered, tag: 'recovery_code' },
              'recovery_mail_error',
            );
          }
        }
      }
    });

    // Răspunde întotdeauna 204 pentru a nu dezvălui existența sau starea contului.
    return c.body(null, 204);
  };
}

export function handleRecoveryStart(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const now = deps.clock.now();
    const meta = getRequestMeta(c, deps.config.trustProxy);

    const ipRl = await rateLimit(
      deps.db,
      `recovery-start-ip:${ipTrunc(meta.ip)}`,
      RECOVERY_START_IP_LIMIT,
      RECOVERY_STEP_WINDOW_SEC,
      now,
    );
    if (!ipRl.ok) {
      throw new HttpError(429, 'rate_limited', ipRl.retryAfterSec);
    }

    const body = await parseJsonBody(c, RecoveryStartBody);
    const email = normalizeEmail(body.email);

    const emailRl = await rateLimit(
      deps.db,
      emailRateKey(deps.config.serverHmacSecret, 'recovery-start-email', email),
      RECOVERY_START_EMAIL_LIMIT,
      RECOVERY_STEP_WINDOW_SEC,
      now,
    );
    if (!emailRl.ok) {
      throw new HttpError(429, 'rate_limited', emailRl.retryAfterSec);
    }

    const rows = await deps.db
      .select({
        id: users.id,
        emailVerifiedAt: users.emailVerifiedAt,
        recoverySetAt: users.recoverySetAt,
        disabledAt: users.disabledAt,
        totpEnabledAt: users.totpEnabledAt,
        recoverySalt: users.recoverySalt,
        wrappedDekRecovery: users.wrappedDekRecovery,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    const user = rows[0];
    if (
      !user ||
      user.emailVerifiedAt === null ||
      user.recoverySetAt === null ||
      user.disabledAt !== null ||
      user.recoverySalt === null ||
      user.wrappedDekRecovery === null
    ) {
      throw new HttpError(400, 'invalid_code');
    }

    // Nu marcăm încă `verified_at`: trebuie mai întâi verificat 2FA dacă este activ.
    const codeResult = await checkCode(
      deps.db,
      deps.config.serverHmacSecret,
      user.id,
      'recovery',
      body.code,
      now,
      { consume: false, markVerified: false },
    );

    // Anti-enumerare: toate eșecurile de cod ('invalid', 'expired', 'too_many') răspund uniform.
    if (codeResult !== 'ok') {
      throw new HttpError(400, 'invalid_code');
    }

    if (user.totpEnabledAt !== null) {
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
        throw new HttpError(401, 'invalid_credentials');
      }
    }

    const marked = await markCodeVerified(
      deps.db,
      deps.config.serverHmacSecret,
      user.id,
      'recovery',
      body.code,
      now,
    );
    if (!marked) {
      throw new HttpError(400, 'invalid_code');
    }

    const response: RecoveryStartResponse = {
      userId: user.id,
      recoverySalt: b64u.encode(user.recoverySalt),
      wrappedDekRecovery: user.wrappedDekRecovery,
    };
    return c.json(response, 200);
  };
}

type CompleteTxOutcome =
  | { kind: 'ok'; token: string }
  | { kind: 'replay_ok'; token: string }
  | { kind: 'invalid' }
  | { kind: 'expired' }
  | { kind: 'too_many' }
  | { kind: 'not_verified' }
  | { kind: 'precondition_failed' };

export function handleRecoveryComplete(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const now = deps.clock.now();
    const meta = getRequestMeta(c, deps.config.trustProxy);

    const ipRl = await rateLimit(
      deps.db,
      `recovery-complete-ip:${ipTrunc(meta.ip)}`,
      RECOVERY_COMPLETE_IP_LIMIT,
      RECOVERY_STEP_WINDOW_SEC,
      now,
    );
    if (!ipRl.ok) {
      throw new HttpError(429, 'rate_limited', ipRl.retryAfterSec);
    }

    const body = await parseJsonBody(c, RecoveryCompleteBody);
    const email = normalizeEmail(body.email);

    const emailRl = await rateLimit(
      deps.db,
      emailRateKey(deps.config.serverHmacSecret, 'recovery-complete-email', email),
      RECOVERY_COMPLETE_EMAIL_LIMIT,
      RECOVERY_STEP_WINDOW_SEC,
      now,
    );
    if (!emailRl.ok) {
      throw new HttpError(429, 'rate_limited', emailRl.retryAfterSec);
    }

    if (body.newKdfParams.m < deps.config.minKdfMemory) {
      throw new HttpError(400, 'invalid_input');
    }

    const rows = await deps.db
      .select({
        id: users.id,
        email: users.email,
        emailVerifiedAt: users.emailVerifiedAt,
        recoverySetAt: users.recoverySetAt,
        disabledAt: users.disabledAt,
        totpEnabledAt: users.totpEnabledAt,
        dekProofHash: users.dekProofHash,
        passwordOnly: users.passwordOnly,
      })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    const user = rows[0];
    if (
      !user ||
      user.emailVerifiedAt === null ||
      user.recoverySetAt === null ||
      user.disabledAt !== null
    ) {
      throw new HttpError(400, 'invalid_code');
    }

    const nextStage: SessionStage =
      user.totpEnabledAt === null && !user.passwordOnly ? 'onboarding' : 'full';
    const newKdfSaltBytes = Buffer.from(b64u.decode(body.newKdfSalt));
    const newRecoverySaltBytes = Buffer.from(b64u.decode(body.newRecoverySalt));

    const outcome = await deps.db.transaction<CompleteTxOutcome>(async (tx) => {
      const [current] = await tx
        .select({ passwordOnly: users.passwordOnly, totp: users.totpEnabledAt })
        .from(users)
        .where(eq(users.id, user.id))
        .for('update');
      if (
        !current ||
        current.passwordOnly !== user.passwordOnly ||
        current.totp?.getTime() !== user.totpEnabledAt?.getTime()
      )
        throw new HttpError(400, 'invalid_code');
      // Validează codul email înainte de `dekProof` (evită enumerarea conturilor),
      // dar verifică `dekProof` prin `beforeConsume` ÎNAINTE de consumarea codului.
      const codeResult = await checkCodeTx(
        tx,
        deps.config.serverHmacSecret,
        user.id,
        'recovery',
        body.code,
        now,
        {
          consume: true,
          requestId: body.requestId,
          requireVerified: nextStage === 'full',
          beforeConsume: () => verifyDekProofHash(user.dekProofHash, body.dekProof),
        },
      );

      if (codeResult === 'replay_ok') {
        const token = await createSession(tx, user.id, nextStage, meta, now);
        return { kind: 'replay_ok', token };
      }

      if (codeResult !== 'ok') {
        return { kind: codeResult };
      }

      const newAuthHash = await hashAuthKey(body.newAuthKey);

      // Noul cod de recuperare R' nu se stochează nicăieri în baza de date.
      await tx
        .update(users)
        .set({
          authHash: newAuthHash,
          kdfSalt: newKdfSaltBytes,
          kdfParams: body.newKdfParams,
          wrappedDekPassword: body.newWrappedDekPassword,
          recoverySalt: newRecoverySaltBytes,
          wrappedDekRecovery: body.newWrappedDekRecovery,
          recoverySetAt: now,
          updatedAt: now,
        })
        .where(eq(users.id, user.id));

      await revokeSessions(tx, user.id, undefined, now);
      const token = await createSession(tx, user.id, nextStage, meta, now);
      return { kind: 'ok', token };
    });

    if (outcome.kind === 'precondition_failed') {
      throw new HttpError(403, 'dek_proof_invalid');
    }
    if (outcome.kind === 'not_verified') {
      throw new HttpError(401, 'totp_required');
    }
    // Anti-enumerare: toate eșecurile de cod ('invalid', 'expired', 'too_many') răspund uniform.
    if (outcome.kind === 'invalid' || outcome.kind === 'expired' || outcome.kind === 'too_many') {
      throw new HttpError(400, 'invalid_code');
    }

    if (outcome.kind === 'replay_ok') {
      setSessionCookie(c, outcome.token);
      return c.json({ userId: user.id, stage: nextStage }, 200);
    }

    deps.events?.disconnectUser(user.id, sha256(outcome.token).toString('hex'));

    if (body.newRecoveryCode !== undefined) {
      const kitMail = tplRecoveryKit(body.newRecoveryCode);
      await deps.mailer.send({
        to: user.email,
        ...kitMail,
        tag: 'recovery_kit',
      });
    }

    const pwdMail = tplPasswordChanged(now);
    await deps.mailer.send({
      to: user.email,
      ...pwdMail,
      tag: 'password_changed',
    });

    await audit(deps.db, user.id, 'recuperare', meta, now);

    setSessionCookie(c, outcome.token);
    return c.json({ userId: user.id, stage: nextStage }, 200);
  };
}
