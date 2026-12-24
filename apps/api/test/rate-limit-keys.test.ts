import { randomBytes } from 'node:crypto';
import { b64u } from '@terafolio/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { rateLimits } from '../src/db/schema.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const EMAIL = 'ana.rl@example.com';

describe('Chei de limitare fără email în clar (M-1)', () => {
  const cleanups: TestApp[] = [];

  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()?.close();
  });

  async function makeApp(): Promise<TestApp> {
    const t = await createTestApp();
    cleanups.push(t);
    return t;
  }

  it('login, recovery and lost-2FA keys never contain the email', async () => {
    const t = await makeApp();
    const authKey = b64u.encode(randomBytes(32));
    await t.post('/api/auth/login', { email: EMAIL, authKey });
    await t.post('/api/auth/recovery/request', { email: EMAIL });
    await t.post('/api/auth/recovery/start', { email: EMAIL, code: '12345678' });
    await t.post('/api/auth/2fa/lost/request', { email: EMAIL });
    await t.post('/api/auth/2fa/lost/confirm', { email: EMAIL, code: '12345678' });

    const keys = (await t.db.select({ key: rateLimits.key }).from(rateLimits)).map((r) => r.key);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).not.toContain('ana.rl');
      expect(key).not.toContain('example.com');
    }
    expect(keys.some((k) => k.startsWith('login-fail:'))).toBe(true);
    expect(keys.some((k) => k.startsWith('recovery-req:'))).toBe(true);
    expect(keys.some((k) => k.startsWith('totp-lost-req:'))).toBe(true);
  });

  it('the per-email login limit still applies after hashing', async () => {
    const t = await makeApp();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await t
        .withJar()
        .post('/api/auth/login', { email: EMAIL, authKey: b64u.encode(randomBytes(32)) });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });
});
