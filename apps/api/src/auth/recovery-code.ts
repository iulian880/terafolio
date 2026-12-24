import { b64u, RecoveryRotateBody } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplRecoveryKit } from '../mail/templates.js';
import { rateLimit } from '../security/rate-limit.js';
import { sha256, timingSafeEq } from '../security/server-crypto.js';
import { type AppEnv, getRequestMeta, getSession, parseJsonBody } from './session.js';

export function verifyDekProofHash(storedHash: Buffer, dekProofB64u: string): boolean {
  let raw: Uint8Array;
  try {
    raw = b64u.decode(dekProofB64u);
  } catch {
    return false;
  }
  if (raw.length !== 32) {
    return false;
  }
  const actual = sha256(raw);
  return timingSafeEq(actual, storedHash);
}

export async function verifyDekProof(
  db: Db,
  userId: string,
  dekProofB64u: string,
): Promise<boolean> {
  const rows = await db
    .select({ dekProofHash: users.dekProofHash })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return false;
  }
  return verifyDekProofHash(row.dekProofHash, dekProofB64u);
}

const RECOVERY_ROTATE_LIMIT = 5;
const RECOVERY_ROTATE_WINDOW_SEC = 60 * 60;

export function handleRecoveryRotate(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `recovery-rotate:${session.userId}`,
      RECOVERY_ROTATE_LIMIT,
      RECOVERY_ROTATE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, RecoveryRotateBody);
    const meta = getRequestMeta(c, deps.config.trustProxy);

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

    if (!verifyDekProofHash(user.dekProofHash, body.dekProof)) {
      throw new HttpError(403, 'dek_proof_invalid');
    }

    const recoverySaltBytes = Buffer.from(b64u.decode(body.recoverySalt));

    // Codul de recuperare R nu este stocat nicăieri în baza de date și nu este logat.
    await deps.db
      .update(users)
      .set({
        recoverySalt: recoverySaltBytes,
        wrappedDekRecovery: body.wrappedDekRecovery,
        recoverySetAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, session.userId));

    if (body.recoveryCode !== undefined) {
      const rendered = tplRecoveryKit(body.recoveryCode);
      await deps.mailer.send({
        to: user.email,
        ...rendered,
        tag: 'recovery_kit',
      });
    }

    await audit(deps.db, session.userId, 'cod_recuperare_regenerat', meta, now);

    return c.body(null, 204);
  };
}
