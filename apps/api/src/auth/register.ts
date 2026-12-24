import { b64u, LEGAL_VERSION, RegisterBody } from '@terafolio/shared';
import { type Algorithm, hash, hashRaw, parseOptions } from '@node-rs/argon2';
import type { Context } from 'hono';
import type { AppDeps } from '../app.js';
import { users } from '../db/schema.js';
import { HttpError } from '../errors.js';
import { tplVerify } from '../mail/templates.js';
import { rateLimit } from '../security/rate-limit.js';
import { ipTrunc, normalizeEmail, sha256, timingSafeEq } from '../security/server-crypto.js';
import { issueCode } from './email-codes.js';
import {
  type AppEnv,
  createSession,
  getRequestMeta,
  parseJsonBody,
  setSessionCookie,
} from './session.js';

const REGISTER_LIMIT = 5;
const REGISTER_WINDOW_SEC = 60 * 60;
const ARGON2ID = 2 as Algorithm;

/**
 * Parametrii Argon2id pentru hash-ul `authKey`, fixați explicit (valorile implicite
 * ale `@node-rs/argon2@2.2.2`, citite și înghețate) ca o actualizare de bibliotecă
 * să nu-i schimbe pe tăcute. `verifyAuthKey` citește parametrii din hash, deci
 * hash-urile vechi se verifică în continuare.
 */
export const AUTH_HASH_PARAMS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export async function hashAuthKey(authKeyB64u: string): Promise<string> {
  const raw = Buffer.from(b64u.decode(authKeyB64u));
  if (raw.length !== 32) {
    throw new HttpError(400, 'invalid_input');
  }
  return hash(raw, { algorithm: ARGON2ID, ...AUTH_HASH_PARAMS });
}

/**
 * Verifică un `authKey` binar (32 de octeți în base64url) față de un hash PHC Argon2.
 * Folosește `parseOptions` + `hashRaw` + `timingSafeEq` deoarece `verify()` din
 * `@node-rs/argon2@2.2.2` respinge buffer-ele care conțin secvențe non-UTF-8.
 */
export async function verifyAuthKey(authHash: string, authKeyB64u: string): Promise<boolean> {
  let raw: Buffer;
  try {
    raw = Buffer.from(b64u.decode(authKeyB64u));
  } catch {
    return false;
  }
  if (raw.length !== 32) {
    return false;
  }

  let opts: ReturnType<typeof parseOptions>;
  let salt: Buffer;
  let expected: Buffer;
  try {
    const parts = authHash.split('$');
    if (parts.length !== 6 || parts[0] !== '') {
      return false;
    }
    const saltB64 = parts[4];
    const digestB64 = parts[5];
    if (!saltB64 || !digestB64) {
      return false;
    }
    opts = parseOptions(authHash);
    salt = Buffer.from(saltB64, 'base64');
    expected = Buffer.from(digestB64, 'base64');
    if (salt.length !== opts.saltLen || expected.length !== opts.outputLen) {
      return false;
    }
  } catch {
    return false;
  }

  const actual = await hashRaw(raw, {
    algorithm: opts.algorithm,
    version: opts.version,
    memoryCost: opts.memoryCost,
    timeCost: opts.timeCost,
    parallelism: opts.parallelism,
    outputLen: opts.outputLen,
    salt,
  });
  return timingSafeEq(actual, expected);
}

type PgErrorInfo = {
  code?: string;
  constraint?: string;
};

function getPgError(err: unknown): PgErrorInfo | null {
  let current: unknown = err;
  for (let depth = 0; depth < 3 && current && typeof current === 'object'; depth++) {
    const rec = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof rec.code === 'string') {
      return {
        code: rec.code,
        ...(typeof rec.constraint === 'string' ? { constraint: rec.constraint } : {}),
      };
    }
    current = rec.cause;
  }
  return null;
}

export function handleRegister(deps: AppDeps) {
  return async (c: Context<AppEnv>): Promise<Response> => {
    const now = deps.clock.now();
    const meta = getRequestMeta(c, deps.config.trustProxy);
    const rl = await rateLimit(
      deps.db,
      `register:${ipTrunc(meta.ip)}`,
      REGISTER_LIMIT,
      REGISTER_WINDOW_SEC,
      now,
    );
    if (!rl.ok) {
      throw new HttpError(429, 'rate_limited', rl.retryAfterSec);
    }

    const body = await parseJsonBody(c, RegisterBody);
    const email = normalizeEmail(body.email);

    // The account exists only together with the express acceptance of the documents in force.
    if (body.termsVersion !== LEGAL_VERSION) {
      throw new HttpError(409, 'terms_outdated');
    }

    if (body.kdfParams.m < deps.config.minKdfMemory) {
      throw new HttpError(400, 'invalid_input');
    }

    const kdfSaltBytes = Buffer.from(b64u.decode(body.kdfSalt));
    const dekProofBytes = b64u.decode(body.dekProof);

    const authHash = await hashAuthKey(body.authKey);
    const dekProofHash = sha256(dekProofBytes);

    try {
      await deps.db.insert(users).values({
        id: body.userId,
        email,
        authHash,
        kdfSalt: kdfSaltBytes,
        kdfParams: body.kdfParams,
        wrappedDekPassword: body.wrappedDekPassword,
        dekProofHash,
        termsVersion: body.termsVersion,
        termsAcceptedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      const pgErr = getPgError(err);
      if (pgErr?.code === '23505') {
        if (
          pgErr.constraint === 'users_email_unique' ||
          pgErr.constraint === 'users_email_lower_idx' ||
          pgErr.constraint?.includes('email')
        ) {
          throw new HttpError(409, 'email_taken');
        }
        throw new HttpError(409, 'conflict');
      }
      throw err;
    }

    const token = await createSession(
      deps.db,
      body.userId,
      'onboarding',
      meta,
      now,
      body.rememberDevice,
    );

    const code = await issueCode(deps.db, deps.config.serverHmacSecret, body.userId, 'verify', now);
    const rendered = tplVerify(code);
    await deps.mailer.send({
      to: email,
      ...rendered,
      tag: 'verify',
    });

    setSessionCookie(c, token);
    return c.json({ stage: 'onboarding' as const }, 201);
  };
}
