import { randomUUID } from 'node:crypto';
import {
  TotpConfirmBody,
  type TotpConfirmResponse,
  TotpSetupBody,
  type TotpSetupResponse,
  utf8,
} from '@terafolio/shared';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import type { Context } from 'hono';
import * as OTPAuth from 'otpauth';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import type { Db } from '../db/client.js';
import { emailCodes, sessions, totpBackupCodes, totpResetRequests, users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { MAX_AUTH_BODY_BYTES, readLimitedText } from '../security/body-limit.js';
import { rateLimit } from '../security/rate-limit.js';
import { openServer, sealServer, totpAad } from '../security/server-crypto.js';
import { generateBackupCodes, verifySecondFactor } from './backup-codes.js';
import { verifyAuthKey } from './register.js';
import {
  type AppEnv,
  getRequestMeta,
  getSession,
  parseJsonBody,
  upgradeSession,
  rememberAfterSetup,
  revokeSessions,
} from './session.js';

const TOTP_ISSUER = 'Terafolio';
const TOTP_ALGORITHM = 'SHA1';
const TOTP_DIGITS = 6;
const TOTP_PERIOD = 30;
const TOTP_WINDOW = 1;
const TOTP_SETUP_LIMIT = 10;
const TOTP_CONFIRM_LIMIT = 10;
const TOTP_RATE_WINDOW_SEC = 15 * 60;

export function totpFor(secretB32: string, email: string): OTPAuth.TOTP {
  return new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: email,
    algorithm: TOTP_ALGORITHM,
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretB32),
  });
}

export function verifyPendingTotp(
  secretB32: string,
  email: string,
  token: string,
  now: Date,
): number | null {
  const totp = totpFor(secretB32, email);
  const currentCounter = Math.floor(now.getTime() / 1000 / TOTP_PERIOD);
  const delta = totp.validate({
    token,
    timestamp: now.getTime(),
    window: TOTP_WINDOW,
  });
  if (delta === null) {
    return null;
  }
  return currentCounter + delta;
}

export async function verifyTotp(
  db: Db,
  appEncryptionKey: Uint8Array,
  userId: string,
  token: string,
  now: Date,
): Promise<boolean> {
  const rows = await db
    .select({
      email: users.email,
      totpSecretEnc: users.totpSecretEnc,
      totpLastCounter: users.totpLastCounter,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const user = rows[0];
  if (!user || user.totpSecretEnc === null) {
    return false;
  }

  const aad = totpAad(userId);
  let secretB32: string;
  try {
    secretB32 = openServer(appEncryptionKey, user.totpSecretEnc, aad).toString('utf8');
  } catch {
    // A secret that does not authenticate for this user (tampered, moved or sealed without
    // the user-bound AAD) never verifies: there is no legacy fallback.
    return false;
  }
  const totp = totpFor(secretB32, user.email);
  const currentCounter = Math.floor(now.getTime() / 1000 / TOTP_PERIOD);
  const delta = totp.validate({
    token,
    timestamp: now.getTime(),
    window: TOTP_WINDOW,
    afterCounter: user.totpLastCounter,
  });
  if (delta === null) {
    return false;
  }

  const matchedCounter = currentCounter + delta;
  if (user.totpLastCounter !== null && matchedCounter <= user.totpLastCounter) {
    return false;
  }

  const updated = await db
    .update(users)
    .set({
      totpLastCounter: matchedCounter,
      updatedAt: now,
    })
    .where(
      and(
        eq(users.id, userId),
        or(isNull(users.totpLastCounter), lt(users.totpLastCounter, matchedCounter)),
      ),
    )
    .returning({ id: users.id });

  return updated.length === 1;
}

async function parseOptionalTotpSetupBody(c: Context<AppEnv>): Promise<TotpSetupBody> {
  const rawText = await readLimitedText(c.req.raw, MAX_AUTH_BODY_BYTES);
  if (rawText.trim().length === 0) {
    return {};
  }
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw new HttpError(400, 'invalid_input');
  }
  return TotpSetupBody.parse(raw);
}

export function handleTotpSetup(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `2fa-setup:${session.userId}`,
      TOTP_SETUP_LIMIT,
      TOTP_RATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const rows = await deps.db
      .select({
        email: users.email,
        emailVerifiedAt: users.emailVerifiedAt,
        totpEnabledAt: users.totpEnabledAt,
        passwordOnly: users.passwordOnly,
        authHash: users.authHash,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }

    if (session.stage === 'onboarding') {
      if (user.emailVerifiedAt === null || user.totpEnabledAt !== null || user.passwordOnly) {
        throw new HttpError(403, 'forbidden');
      }
    } else if (user.passwordOnly && !user.totpEnabledAt) {
      const { authKey } = await parseJsonBody(c, TotpSetupBody);
      if (!authKey || !(await verifyAuthKey(user.authHash, authKey)))
        throw new HttpError(401, 'invalid_credentials');
    } else {
      const body = await parseOptionalTotpSetupBody(c);
      if (body.totp === undefined && body.backupCode === undefined) {
        throw new HttpError(401, 'totp_required');
      }
      const ok = await verifySecondFactor(deps.db, deps, session.userId, body, now);
      if (!ok) {
        await audit(
          deps.db,
          session.userId,
          '2fa_verificare_esuata',
          getRequestMeta(c, deps.config.trustProxy),
          now,
        );
        throw new HttpError(401, 'invalid_credentials');
      }
    }

    const secret = new OTPAuth.Secret({ size: 20 });
    const pendingEnc = sealServer(
      deps.config.appEncryptionKey,
      utf8(secret.base32),
      totpAad(session.userId),
    );

    const setupWhere =
      session.stage === 'onboarding'
        ? and(
            eq(users.id, session.userId),
            isNull(users.totpEnabledAt),
            eq(users.passwordOnly, false),
          )
        : and(
            eq(users.id, session.userId),
            eq(users.passwordOnly, user.passwordOnly),
            eq(users.authHash, user.authHash),
          );

    const updated = await deps.db
      .update(users)
      .set({
        totpPendingEnc: pendingEnc,
        updatedAt: now,
      })
      .where(setupWhere)
      .returning({ id: users.id });

    if (updated.length !== 1) {
      throw new HttpError(403, 'forbidden');
    }

    const totp = totpFor(secret.base32, user.email);
    const response: TotpSetupResponse = {
      secret: secret.base32,
      otpauthUri: totp.toString(),
    };
    return c.json(response, 200);
  };
}

export function handleTotpConfirm(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `2fa-confirm:${session.userId}`,
      TOTP_CONFIRM_LIMIT,
      TOTP_RATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, TotpConfirmBody);
    const meta = getRequestMeta(c, deps.config.trustProxy);

    const rows = await deps.db
      .select({
        email: users.email,
        totpPendingEnc: users.totpPendingEnc,
        totpEnabledAt: users.totpEnabledAt,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }
    if (session.stage === 'onboarding' && user.totpEnabledAt !== null) {
      throw new HttpError(403, 'forbidden');
    }
    if (user.totpPendingEnc === null) {
      throw new HttpError(400, 'invalid_input');
    }

    const pendingEnc = user.totpPendingEnc;
    const aad = totpAad(session.userId);
    let secretB32: string;
    try {
      secretB32 = openServer(deps.config.appEncryptionKey, pendingEnc, aad).toString('utf8');
    } catch {
      throw new HttpError(400, 'invalid_input');
    }
    const matchedCounter = verifyPendingTotp(secretB32, user.email, body.totp, now);
    if (matchedCounter === null) {
      throw new HttpError(400, 'invalid_code');
    }

    const { display, hashes } = generateBackupCodes(deps.config.serverHmacSecret, session.userId);

    let cancelledResets = 0;
    await deps.db.transaction(async (tx) => {
      const confirmWhere =
        session.stage === 'onboarding'
          ? and(
              eq(users.id, session.userId),
              eq(users.totpPendingEnc, pendingEnc),
              isNull(users.totpEnabledAt),
            )
          : and(eq(users.id, session.userId), eq(users.totpPendingEnc, pendingEnc));

      const updated = await tx
        .update(users)
        .set({
          totpSecretEnc: pendingEnc,
          totpPendingEnc: null,
          totpEnabledAt: now,
          passwordOnly: false,
          totpLastCounter: matchedCounter,
          updatedAt: now,
        })
        .where(confirmWhere)
        .returning({ id: users.id });

      if (updated.length !== 1) {
        if (session.stage === 'onboarding') {
          const check = await tx
            .select({ totpEnabledAt: users.totpEnabledAt })
            .from(users)
            .where(eq(users.id, session.userId))
            .limit(1);
          if (check[0]?.totpEnabledAt !== null) {
            throw new HttpError(403, 'forbidden');
          }
        }
        throw new HttpError(400, 'invalid_input');
      }

      await tx.delete(totpBackupCodes).where(eq(totpBackupCodes.userId, session.userId));
      await tx.insert(totpBackupCodes).values(
        hashes.map((codeHash) => ({
          id: randomUUID(),
          userId: session.userId,
          codeHash,
        })),
      );

      if (session.stage === 'onboarding') {
        await upgradeSession(tx, session, now);
      } else {
        if (!user.totpEnabledAt) {
          await revokeSessions(tx, session.userId, session.id, now);
          await tx
            .delete(emailCodes)
            .where(and(eq(emailCodes.userId, session.userId), eq(emailCodes.purpose, 'recovery')));
        }
        // A voluntary reconfiguration proves the user holds 2FA again: any pending
        // "lost 2FA" reset request is moot and must not fire later.
        const cancelled = await tx
          .update(totpResetRequests)
          .set({ cancelledAt: now })
          .where(
            and(
              eq(totpResetRequests.userId, session.userId),
              isNull(totpResetRequests.cancelledAt),
              isNull(totpResetRequests.completedAt),
            ),
          )
          .returning({ id: totpResetRequests.id });
        cancelledResets = cancelled.length;
      }

      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          and(
            eq(sessions.userId, session.userId),
            eq(sessions.stage, 'onboarding'),
            isNull(sessions.revokedAt),
          ),
        );
    });

    await audit(deps.db, session.userId, '2fa_configurat', meta, now);
    if (cancelledResets > 0) {
      await audit(deps.db, session.userId, '2fa_pierdut_anulat', meta, now);
    }

    if (session.stage === 'full' && !user.totpEnabledAt)
      deps.events?.disconnectUser(session.userId, session.id.toString('hex'));
    rememberAfterSetup(c, session);
    const response: TotpConfirmResponse = { backupCodes: display };
    return c.json(response, 200);
  };
}
