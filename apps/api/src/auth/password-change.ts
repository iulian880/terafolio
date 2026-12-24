import { b64u, PasswordChangeBody } from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplPasswordChanged } from '../mail/templates.js';
import { rateLimit } from '../security/rate-limit.js';
import { verifyDekProofHash } from './recovery-code.js';
import { hashAuthKey, verifyAuthKey } from './register.js';
import {
  type AppEnv,
  getRequestMeta,
  getSession,
  parseJsonBody,
  revokeSessions,
} from './session.js';

const PASSWORD_CHANGE_LIMIT = 5;
const PASSWORD_CHANGE_WINDOW_SEC = 15 * 60;

export function handlePasswordChange(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const now = deps.clock.now();

    const rl = await rateLimit(
      deps.db,
      `pw-change:${session.userId}`,
      PASSWORD_CHANGE_LIMIT,
      PASSWORD_CHANGE_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, PasswordChangeBody);
    const meta = getRequestMeta(c, deps.config.trustProxy);

    if (body.newKdfParams.m < deps.config.minKdfMemory) {
      throw new HttpError(400, 'invalid_input');
    }

    const rows = await deps.db
      .select({
        email: users.email,
        authHash: users.authHash,
        dekProofHash: users.dekProofHash,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    const user = rows[0];
    if (!user) {
      throw new HttpError(401, 'unauthorized');
    }

    // Verificăm dovada DEK ÎNAINTE de Argon2id pentru a preveni folosirea rutei
    // ca oracol de parolă dintr-o sesiune blocată (fără DEK).
    if (!verifyDekProofHash(user.dekProofHash, body.dekProof)) {
      throw new HttpError(403, 'dek_proof_invalid');
    }

    const currentOk = await verifyAuthKey(user.authHash, body.currentAuthKey);
    if (!currentOk) {
      throw new HttpError(401, 'invalid_credentials');
    }

    const newAuthHash = await hashAuthKey(body.newAuthKey);
    const newKdfSaltBytes = Buffer.from(b64u.decode(body.newKdfSalt));

    await deps.db.transaction(async (tx) => {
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
    });

    deps.events?.disconnectUser(session.userId, session.id.toString('hex'));

    const rendered = tplPasswordChanged(now);
    await deps.mailer.send({
      to: user.email,
      ...rendered,
      tag: 'password_changed',
    });

    await audit(deps.db, session.userId, 'parola_schimbata', meta, now);

    return c.body(null, 204);
  };
}
