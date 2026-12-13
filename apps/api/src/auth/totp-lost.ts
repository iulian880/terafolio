import { randomUUID } from 'node:crypto';
import {
  TotpLostConfirmBody,
  type TotpLostConfirmResponse,
  TotpLostRequestBody,
} from '@dc/shared';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import { totpResetRequests, users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplTotpLostCode, tplTotpLostRequested } from '../mail/templates.js';
import { rateLimit } from '../security/rate-limit.js';
import { normalizeEmail } from '../security/server-crypto.js';
import { checkCodeTx, issueCode } from './email-codes.js';
import { type AppEnv, getRequestMeta, getSession, parseJsonBody } from './session.js';

const TOTP_LOST_REQ_LIMIT = 3;
const TOTP_LOST_REQ_WINDOW_SEC = 60 * 60;
const TOTP_RESET_WAIT_MS = 7 * 24 * 60 * 60 * 1000;

export function handleTotpLostRequest(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const body = await parseJsonBody(c, TotpLostRequestBody);
    const email = normalizeEmail(body.email);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `totp-lost-req:${email}`,
      TOTP_LOST_REQ_LIMIT,
      TOTP_LOST_REQ_WINDOW_SEC,
      now,
    );

    if (rl.ok) {
      const rows = await deps.db
        .select({
          id: users.id,
          email: users.email,
          totpEnabledAt: users.totpEnabledAt,
          disabledAt: users.disabledAt,
        })
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .limit(1);

      const user = rows[0];
      if (user && user.totpEnabledAt !== null && user.disabledAt === null) {
        const code = await issueCode(
          deps.db,
          deps.config.serverHmacSecret,
          user.id,
          'totp_lost',
          now,
        );
        const rendered = tplTotpLostCode(code);
        await deps.mailer.send({
          to: user.email,
          ...rendered,
          tag: 'totp_lost_code',
        });
      }
    }

    // Anti-enumerare: răspunde întotdeauna 204.
    return c.body(null, 204);
  };
}

type ConfirmTxOutcome =
  | { kind: 'invalid' }
  | { kind: 'expired' }
  | { kind: 'too_many' }
  | { kind: 'existing'; effectiveAt: Date }
  | { kind: 'created'; userId: string; email: string; effectiveAt: Date };

export function handleTotpLostConfirm(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const body = await parseJsonBody(c, TotpLostConfirmBody);
    const email = normalizeEmail(body.email);
    const now = deps.clock.now();
    const meta = getRequestMeta(c);

    const outcome = await deps.db.transaction<ConfirmTxOutcome>(async (tx) => {
      // Blocăm rândul utilizatorului pentru a preveni cereri deschise duplicate în curse concurente.
      const rows = await tx
        .select({
          id: users.id,
          email: users.email,
          totpEnabledAt: users.totpEnabledAt,
          disabledAt: users.disabledAt,
        })
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .limit(1)
        .for('update');

      const user = rows[0];
      if (!user || user.totpEnabledAt === null || user.disabledAt !== null) {
        return { kind: 'invalid' };
      }

      const codeResult = await checkCodeTx(
        tx,
        deps.config.serverHmacSecret,
        user.id,
        'totp_lost',
        body.code,
        now,
        { consume: true },
      );

      if (codeResult === 'invalid' || codeResult === 'expired' || codeResult === 'too_many') {
        return { kind: codeResult };
      }
      if (codeResult !== 'ok') {
        return { kind: 'invalid' };
      }

      const existingRows = await tx
        .select({ effectiveAt: totpResetRequests.effectiveAt })
        .from(totpResetRequests)
        .where(
          and(
            eq(totpResetRequests.userId, user.id),
            isNull(totpResetRequests.cancelledAt),
            isNull(totpResetRequests.completedAt),
          ),
        )
        .orderBy(desc(totpResetRequests.requestedAt))
        .limit(1);

      const existing = existingRows[0];
      if (existing) {
        return { kind: 'existing', effectiveAt: existing.effectiveAt };
      }

      const effectiveAt = new Date(now.getTime() + TOTP_RESET_WAIT_MS);
      await tx.insert(totpResetRequests).values({
        id: randomUUID(),
        userId: user.id,
        requestedAt: now,
        effectiveAt,
      });

      return {
        kind: 'created',
        userId: user.id,
        email: user.email,
        effectiveAt,
      };
    });

    if (outcome.kind === 'invalid') {
      throw new HttpError(400, 'invalid_code');
    }
    if (outcome.kind === 'expired') {
      throw new HttpError(400, 'code_expired');
    }
    if (outcome.kind === 'too_many') {
      throw new HttpError(400, 'too_many_attempts');
    }

    if (outcome.kind === 'created') {
      const rendered = tplTotpLostRequested(outcome.effectiveAt);
      await deps.mailer.send({
        to: outcome.email,
        ...rendered,
        tag: 'totp_lost_requested',
      });
      await audit(deps.db, outcome.userId, '2fa_pierdut_cerere', meta, now);
    }

    const response: TotpLostConfirmResponse = {
      effectiveAt: outcome.effectiveAt.toISOString(),
    };
    return c.json(response, 200);
  };
}

export function handleTotpLostCancel(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();
    const meta = getRequestMeta(c);

    const cancelled = await deps.db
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

    if (cancelled.length > 0) {
      await audit(deps.db, session.userId, '2fa_pierdut_anulat', meta, now);
    }

    return c.body(null, 204);
  };
}
