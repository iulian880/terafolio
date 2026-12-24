import { randomInt, randomUUID } from 'node:crypto';
import { TotpConfirmBody, type TotpConfirmResponse } from '@terafolio/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import type { Config } from '../config.js';
import type { Db } from '../db/client.js';
import { totpBackupCodes } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { rateLimit } from '../security/rate-limit.js';
import { hmac, timingSafeEq } from '../security/server-crypto.js';
import { type AppEnv, getRequestMeta, getSession, parseJsonBody } from './session.js';
import { verifyTotp } from './totp.js';

const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const BACKUP_CODE_COUNT = 10;
const BACKUP_CODE_LEN = 10;
const BACKUP_REGEN_LIMIT = 5;
const BACKUP_REGEN_WINDOW_SEC = 15 * 60;

export function normalizeBackupCode(input: string): string {
  return input
    .replace(/[\s-]+/g, '')
    .toUpperCase()
    .replaceAll('I', '1')
    .replaceAll('L', '1')
    .replaceAll('O', '0');
}

export function generateBackupCodes(
  hmacSecret: Uint8Array,
  userId: string,
): { display: string[]; hashes: Buffer[] } {
  const seen = new Set<string>();
  const display: string[] = [];
  const hashes: Buffer[] = [];

  while (display.length < BACKUP_CODE_COUNT) {
    let raw = '';
    for (let i = 0; i < BACKUP_CODE_LEN; i++) {
      raw += CROCKFORD_ALPHABET.charAt(randomInt(0, CROCKFORD_ALPHABET.length));
    }
    if (seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    display.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
    hashes.push(hmac(hmacSecret, `backup|${userId}|${raw}`));
  }

  return { display, hashes };
}

async function consumeBackupCode(
  db: Db,
  hmacSecret: Uint8Array,
  userId: string,
  code: string,
  now: Date,
): Promise<boolean> {
  const normalized = normalizeBackupCode(code);
  if (normalized.length === 0) {
    return false;
  }

  const candidateHash = hmac(hmacSecret, `backup|${userId}|${normalized}`);
  const rows = await db
    .select({
      id: totpBackupCodes.id,
      codeHash: totpBackupCodes.codeHash,
    })
    .from(totpBackupCodes)
    .where(and(eq(totpBackupCodes.userId, userId), isNull(totpBackupCodes.usedAt)));

  let matchedId: string | null = null;
  for (const row of rows) {
    if (timingSafeEq(row.codeHash, candidateHash)) {
      matchedId = row.id;
    }
  }

  if (matchedId === null) {
    return false;
  }

  const updated = await db
    .update(totpBackupCodes)
    .set({ usedAt: now })
    .where(and(eq(totpBackupCodes.id, matchedId), isNull(totpBackupCodes.usedAt)))
    .returning({ id: totpBackupCodes.id });

  return updated.length === 1;
}

export { consumeBackupCode as useBackupCode };

export type SecondFactorDeps = {
  config: Pick<Config, 'appEncryptionKey' | 'serverHmacSecret'>;
};

export async function verifySecondFactor(
  db: Db,
  deps: SecondFactorDeps,
  userId: string,
  input: { totp?: string | undefined; backupCode?: string | undefined },
  now: Date,
): Promise<boolean> {
  if (input.totp !== undefined) {
    return verifyTotp(db, deps.config.appEncryptionKey, userId, input.totp, now);
  }
  if (input.backupCode !== undefined) {
    return consumeBackupCode(db, deps.config.serverHmacSecret, userId, input.backupCode, now);
  }
  return false;
}

export function handleRegenerateBackupCodes(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `2fa-backup-regen:${session.userId}`,
      BACKUP_REGEN_LIMIT,
      BACKUP_REGEN_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, TotpConfirmBody);
    const meta = getRequestMeta(c, deps.config.trustProxy);

    const ok = await verifyTotp(
      deps.db,
      deps.config.appEncryptionKey,
      session.userId,
      body.totp,
      now,
    );
    if (!ok) {
      await audit(deps.db, session.userId, '2fa_verificare_esuata', meta, now);
      throw new HttpError(401, 'invalid_credentials');
    }

    const { display, hashes } = generateBackupCodes(deps.config.serverHmacSecret, session.userId);

    await deps.db.transaction(async (tx) => {
      await tx.delete(totpBackupCodes).where(eq(totpBackupCodes.userId, session.userId));
      await tx.insert(totpBackupCodes).values(
        hashes.map((codeHash) => ({
          id: randomUUID(),
          userId: session.userId,
          codeHash,
        })),
      );
    });

    await audit(deps.db, session.userId, 'coduri_rezerva_regenerate', meta, now);

    const response: TotpConfirmResponse = { backupCodes: display };
    return c.json(response, 200);
  };
}
