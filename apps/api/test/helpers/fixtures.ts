import { randomBytes, randomUUID } from 'node:crypto';
import { b64u, KDF_DEFAULT, type RegisterBody } from '@dc/shared';
import type { MailTag, MemoryMailer } from '../../src/mail/mailer.js';
import type { TestApp } from './test-app.js';

export function fakeAccount(
  email: string,
  overrides: Partial<RegisterBody> = {},
): RegisterBody {
  return {
    userId: randomUUID(),
    email,
    authKey: b64u.encode(randomBytes(32)),
    kdfSalt: b64u.encode(randomBytes(16)),
    kdfParams: { ...KDF_DEFAULT },
    wrappedDekPassword: {
      v: 1,
      iv: b64u.encode(randomBytes(12)),
      ct: b64u.encode(randomBytes(48)),
    },
    dekProof: b64u.encode(randomBytes(32)),
    ...overrides,
  };
}

export function lastCode(mailer: MemoryMailer, tag: MailTag): string {
  for (let i = mailer.sent.length - 1; i >= 0; i--) {
    const msg = mailer.sent[i];
    if (msg && msg.tag === tag) {
      const match = msg.text.match(/(\d{8})/);
      if (match?.[1]) {
        return match[1];
      }
      throw new Error(`Mesajul cu tag '${tag}' nu conține un cod de 8 cifre`);
    }
  }
  throw new Error(`Nu a fost trimis niciun email cu tag '${tag}'`);
}

export async function registerAndVerify(
  t: TestApp,
  email: string,
): Promise<{ body: RegisterBody }> {
  const body = fakeAccount(email);
  const regRes = await t.post('/api/auth/register', body);
  if (regRes.status !== 201) {
    throw new Error(`registerAndVerify: register a eșuat cu status ${regRes.status}`);
  }
  const code = lastCode(t.mailer, 'verify');
  const verRes = await t.post('/api/auth/verify-email', { code });
  if (verRes.status !== 200) {
    throw new Error(`registerAndVerify: verify-email a eșuat cu status ${verRes.status}`);
  }
  return { body };
}
