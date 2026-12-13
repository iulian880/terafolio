import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.js';
import { emailCodes } from '../db/schema.js';
import { hmac, randomDigits, timingSafeEq } from '../security/server-crypto.js';

export type EmailCodePurpose = 'verify' | 'recovery' | 'device_reset' | 'totp_lost';

export type CheckCodeResult =
  | 'ok'
  | 'invalid'
  | 'expired'
  | 'too_many'
  | 'replay_ok'
  | 'not_verified'
  | 'precondition_failed';

export type CheckCodeOptions = {
  consume: boolean;
  requestId?: string;
  /** Când `consume: false`, setează `verified_at` automat dacă e `true` (implicit `true`). */
  markVerified?: boolean;
  /** Când `consume: true`, cere ca `verified_at` să fie deja setat (altfel returnează `'not_verified'`). */
  requireVerified?: boolean;
  /** Evaluat după validarea codului (și a `verified_at`), înainte de consum sau `replay_ok`. */
  beforeConsume?: () => boolean;
};

const EMAIL_CODE_TTL_MS = 15 * 60 * 1000;
const EMAIL_CODE_REPLAY_WINDOW_MS = 5 * 60 * 1000;
const EMAIL_CODE_MAX_ATTEMPTS = 5;

function hashEmailCode(
  hmacSecret: Uint8Array,
  purpose: EmailCodePurpose,
  userId: string,
  code: string,
): Buffer {
  return hmac(hmacSecret, `${purpose}|${userId}|${code}`);
}

async function checkReplay(
  tx: Db | Tx,
  userId: string,
  purpose: EmailCodePurpose,
  requestId: string,
  expectedHash: Buffer,
  now: Date,
  opts: Pick<CheckCodeOptions, 'requireVerified' | 'beforeConsume'>,
): Promise<'replay_ok' | 'precondition_failed' | null> {
  const replayed = await tx
    .select({
      codeHash: emailCodes.codeHash,
      usedAt: emailCodes.usedAt,
      verifiedAt: emailCodes.verifiedAt,
    })
    .from(emailCodes)
    .where(
      and(
        eq(emailCodes.userId, userId),
        eq(emailCodes.purpose, purpose),
        eq(emailCodes.requestId, requestId),
        isNotNull(emailCodes.usedAt),
      ),
    )
    .limit(1);

  const replayRow = replayed[0];
  if (!replayRow || replayRow.usedAt === null) {
    return null;
  }

  const elapsedMs = now.getTime() - replayRow.usedAt.getTime();
  if (elapsedMs < 0 || elapsedMs > EMAIL_CODE_REPLAY_WINDOW_MS) {
    return null;
  }

  if (opts.requireVerified && replayRow.verifiedAt === null) {
    return null;
  }

  if (!timingSafeEq(replayRow.codeHash, expectedHash)) {
    return null;
  }

  if (opts.beforeConsume && !opts.beforeConsume()) {
    return 'precondition_failed';
  }

  return 'replay_ok';
}

export async function issueCode(
  db: Db,
  hmacSecret: Uint8Array,
  userId: string,
  purpose: EmailCodePurpose,
  now: Date,
): Promise<string> {
  const code = randomDigits(8);
  const codeHash = hashEmailCode(hmacSecret, purpose, userId, code);
  const expiresAt = new Date(now.getTime() + EMAIL_CODE_TTL_MS);

  await db.transaction(async (tx) => {
    await tx
      .update(emailCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(emailCodes.userId, userId),
          eq(emailCodes.purpose, purpose),
          isNull(emailCodes.usedAt),
        ),
      );

    await tx.insert(emailCodes).values({
      id: randomUUID(),
      userId,
      purpose,
      codeHash,
      attempts: 0,
      expiresAt,
    });
  });

  return code;
}

export async function checkCodeTx(
  tx: Db | Tx,
  hmacSecret: Uint8Array,
  userId: string,
  purpose: EmailCodePurpose,
  code: string,
  now: Date,
  opts: CheckCodeOptions,
): Promise<CheckCodeResult> {
  const expectedHash = hashEmailCode(hmacSecret, purpose, userId, code);

  if (opts.requestId !== undefined) {
    const replayStatus = await checkReplay(
      tx,
      userId,
      purpose,
      opts.requestId,
      expectedHash,
      now,
      opts,
    );
    if (replayStatus !== null) {
      return replayStatus;
    }
  }

  const activeRows = await tx
    .select({
      id: emailCodes.id,
      codeHash: emailCodes.codeHash,
      attempts: emailCodes.attempts,
      expiresAt: emailCodes.expiresAt,
      verifiedAt: emailCodes.verifiedAt,
    })
    .from(emailCodes)
    .where(
      and(
        eq(emailCodes.userId, userId),
        eq(emailCodes.purpose, purpose),
        isNull(emailCodes.usedAt),
      ),
    )
    .orderBy(desc(emailCodes.expiresAt))
    .limit(1)
    .for('update');

  const row = activeRows[0];
  if (!row) {
    // Dacă o cerere concurentă cu același requestId tocmai a consumat codul cât așteptam pe FOR UPDATE,
    // reverificăm fereastra de replay înainte de a întoarce 'invalid'.
    if (opts.requestId !== undefined) {
      const replayStatus = await checkReplay(
        tx,
        userId,
        purpose,
        opts.requestId,
        expectedHash,
        now,
        opts,
      );
      if (replayStatus !== null) {
        return replayStatus;
      }
    }
    return 'invalid';
  }

  if (row.attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
    return 'too_many';
  }

  if (now.getTime() >= row.expiresAt.getTime()) {
    return 'expired';
  }

  if (!timingSafeEq(row.codeHash, expectedHash)) {
    const nextAttempts = row.attempts + 1;
    await tx
      .update(emailCodes)
      .set({ attempts: nextAttempts })
      .where(eq(emailCodes.id, row.id));

    return nextAttempts >= EMAIL_CODE_MAX_ATTEMPTS ? 'too_many' : 'invalid';
  }

  if (opts.consume) {
    if (opts.requireVerified && row.verifiedAt === null) {
      return 'not_verified';
    }
    if (opts.beforeConsume && !opts.beforeConsume()) {
      return 'precondition_failed';
    }
    await tx
      .update(emailCodes)
      .set({
        usedAt: now,
        verifiedAt: row.verifiedAt ?? now,
        requestId: opts.requestId ?? null,
      })
      .where(eq(emailCodes.id, row.id));
  } else if (opts.markVerified !== false) {
    await tx
      .update(emailCodes)
      .set({ verifiedAt: now })
      .where(eq(emailCodes.id, row.id));
  }

  return 'ok';
}

export async function checkCode(
  db: Db,
  hmacSecret: Uint8Array,
  userId: string,
  purpose: EmailCodePurpose,
  code: string,
  now: Date,
  opts: CheckCodeOptions,
): Promise<CheckCodeResult> {
  return db.transaction(async (tx) =>
    checkCodeTx(tx, hmacSecret, userId, purpose, code, now, opts),
  );
}

export async function markCodeVerified(
  db: Db,
  hmacSecret: Uint8Array,
  userId: string,
  purpose: EmailCodePurpose,
  code: string,
  now: Date,
): Promise<boolean> {
  const expectedHash = hashEmailCode(hmacSecret, purpose, userId, code);

  return db.transaction(async (tx) => {
    const activeRows = await tx
      .select({
        id: emailCodes.id,
        codeHash: emailCodes.codeHash,
        attempts: emailCodes.attempts,
        expiresAt: emailCodes.expiresAt,
      })
      .from(emailCodes)
      .where(
        and(
          eq(emailCodes.userId, userId),
          eq(emailCodes.purpose, purpose),
          isNull(emailCodes.usedAt),
        ),
      )
      .orderBy(desc(emailCodes.expiresAt))
      .limit(1)
      .for('update');

    const row = activeRows[0];
    if (
      !row ||
      row.attempts >= EMAIL_CODE_MAX_ATTEMPTS ||
      now.getTime() >= row.expiresAt.getTime() ||
      !timingSafeEq(row.codeHash, expectedHash)
    ) {
      return false;
    }

    await tx
      .update(emailCodes)
      .set({ verifiedAt: now })
      .where(eq(emailCodes.id, row.id));

    return true;
  });
}
