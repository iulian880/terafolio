import { b64u, PasswordChangeBody } from '@dc/shared';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { audit } from '../audit.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplPasswordChanged } from '../mail/templates.js';
import { verifyDekProofHash } from './recovery-code.js';
import { hashAuthKey, verifyAuthKey } from './register.js';
import {
  type AppEnv,
  getRequestMeta,
  getSession,
  parseJsonBody,
  revokeSessions,
} from './session.js';

export function handlePasswordChange(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const session = getSession(c);
    const body = await parseJsonBody(c, PasswordChangeBody);
    const now = deps.clock.now();
    const meta = getRequestMeta(c);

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

    const currentOk = await verifyAuthKey(user.authHash, body.currentAuthKey);
    if (!currentOk) {
      throw new HttpError(401, 'invalid_credentials');
    }

    if (!verifyDekProofHash(user.dekProofHash, body.dekProof)) {
      throw new HttpError(403, 'dek_proof_invalid');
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
