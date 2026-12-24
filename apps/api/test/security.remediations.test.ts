import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  ApiErrorSchema,
  b64u,
  type Envelope,
  KDF_DEFAULT,
  LoginResponse,
  RecoveryStartResponse,
  TotpSetupResponse,
} from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { rateLimits, sessions, users } from '../src/db/schema.js';
import { runMaintenance } from '../src/jobs.js';
import { fakeAccount, lastCode, onboardFull, totpToken } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function fakeEnvelope(ctBytes = 48): Envelope {
  return {
    v: 1,
    iv: b64u.encode(randomBytes(12)),
    ct: b64u.encode(randomBytes(ctBytes)),
  };
}

function fakeRecoveryCode(): string {
  const groups: string[] = [];
  for (let g = 0; g < 8; g++) {
    let part = '';
    for (let i = 0; i < 4; i++) {
      part += CROCKFORD_ALPHABET.charAt(randomInt(0, CROCKFORD_ALPHABET.length));
    }
    groups.push(part);
  }
  return groups.join('-');
}

async function setupRecovery(t: TestApp, dekProof: string): Promise<void> {
  const res = await t.post('/api/recovery-code/rotate', {
    dekProof,
    recoverySalt: b64u.encode(randomBytes(16)),
    wrappedDekRecovery: fakeEnvelope(),
    recoveryCode: fakeRecoveryCode(),
  });
  expect(res.status).toBe(204);
}

function requireReader(res: Response): ReadableStreamDefaultReader<Uint8Array> {
  if (!res.body) {
    throw new Error('Răspunsul SSE nu are body');
  }
  return res.body.getReader();
}

async function readChunkWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs = 2000,
): Promise<{ done: boolean; text: string }> {
  const decoder = new TextDecoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout (${timeoutMs} ms) așteptând chunk SSE`));
        }, timeoutMs);
      }),
    ]);
    return {
      done: result.done,
      text: result.value ? decoder.decode(result.value) : '',
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

describe('Task 23 Wave A — Remedieri de securitate (Backend & Shared)', () => {
  const cleanups: TestApp[] = [];

  async function makeApp(overrides?: Parameters<typeof createTestApp>[0]): Promise<TestApp> {
    const t = await createTestApp(overrides);
    cleanups.push(t);
    return t;
  }

  afterEach(async () => {
    vi.restoreAllMocks();
    while (cleanups.length > 0) {
      const t = cleanups.pop();
      if (t) {
        await t.close();
      }
    }
  });

  it('Fix #1: trustProxy=false ignores spoofed X-Forwarded-For and X-Real-IP for rate limit and sessions.ip_trunc', async () => {
    const t = await makeApp({ trustProxy: false });
    const account = fakeAccount('no-proxy@example.com');

    const regRes = await t.post('/api/auth/register', account, {
      'x-forwarded-for': '203.0.113.55',
      'x-real-ip': '198.51.100.77',
    });
    expect(regRes.status).toBe(201);

    const [sess] = await t.db
      .select({ ipTrunc: sessions.ipTrunc })
      .from(sessions)
      .where(eq(sessions.userId, account.userId));
    expect(sess?.ipTrunc).toBe('0.0.0.0');

    const wrongKey = b64u.encode(randomBytes(32));
    for (let i = 0; i < 10; i++) {
      const res = await t.withJar().post(
        '/api/auth/login',
        { email: `spoof-${i}@example.com`, authKey: wrongKey },
        {
          'x-forwarded-for': `203.0.113.${i + 1}`,
          'x-real-ip': `198.51.100.${i + 1}`,
        },
      );
      expect(res.status).toBe(401);
    }

    // A 11-a cerere cu un alt X-Forwarded-For falsificat trebuie blocată cu 429
    const eleventh = await t.withJar().post(
      '/api/auth/login',
      { email: 'spoof-10@example.com', authKey: wrongKey },
      {
        'x-forwarded-for': '192.0.2.99',
        'x-real-ip': '192.0.2.99',
      },
    );
    expect(eleventh.status).toBe(429);
    const err = ApiErrorSchema.parse(await eleventh.json());
    expect(err.error).toBe('rate_limited');
    expect(err.retryAfterSec).toBeGreaterThan(0);
  });

  it('Fix #2a: enforces 429 rate_limited on 2fa/setup, 2fa/confirm, 2fa/backup-codes/regenerate, password/change, recovery-code/rotate, verify-email, device-reset/complete, sync/pull', async () => {
    const t = await makeApp();

    // verify-email: 10 / 15 min per userId
    const verClient = t.withJar();
    const verAccount = fakeAccount('rl-verify@example.com');
    expect((await verClient.post('/api/auth/register', verAccount)).status).toBe(201);
    for (let i = 0; i < 10; i++) {
      const r = await verClient.post('/api/auth/verify-email', { code: '00000000' });
      expect(r.status).toBe(400);
    }
    const ver11 = await verClient.post('/api/auth/verify-email', { code: '00000000' });
    expect(ver11.status).toBe(429);
    expect(ApiErrorSchema.parse(await ver11.json()).error).toBe('rate_limited');

    // Onboarded user for full routes
    const { body } = await onboardFull(t, 'rl-all@example.com');

    // 2fa/setup: 10 / 15 min per userId (onboardFull used 1 call -> 9 more allowed, next -> 429)
    for (let i = 0; i < 9; i++) {
      const r = await t.post('/api/auth/2fa/setup', {});
      expect(r.status).toBe(401);
    }
    const setupLimited = await t.post('/api/auth/2fa/setup', {});
    expect(setupLimited.status).toBe(429);
    expect(ApiErrorSchema.parse(await setupLimited.json()).error).toBe('rate_limited');

    // 2fa/confirm: 10 / 15 min per userId (onboardFull used 1 call -> 9 more allowed, next -> 429)
    for (let i = 0; i < 9; i++) {
      const r = await t.post('/api/auth/2fa/confirm', { totp: '123456' });
      expect(r.status).toBe(400);
    }
    const confirmLimited = await t.post('/api/auth/2fa/confirm', { totp: '123456' });
    expect(confirmLimited.status).toBe(429);
    expect(ApiErrorSchema.parse(await confirmLimited.json()).error).toBe('rate_limited');

    // 2fa/backup-codes/regenerate: 5 / 15 min per userId
    for (let i = 0; i < 5; i++) {
      const r = await t.post('/api/auth/2fa/backup-codes/regenerate', { totp: '000000' });
      expect(r.status).toBe(401);
    }
    const regenLimited = await t.post('/api/auth/2fa/backup-codes/regenerate', { totp: '000000' });
    expect(regenLimited.status).toBe(429);
    expect(ApiErrorSchema.parse(await regenLimited.json()).error).toBe('rate_limited');

    // password/change: 5 / 15 min per userId + dekProof checked BEFORE Argon2id
    const badDekAndBadPwd = await t.post('/api/auth/password/change', {
      currentAuthKey: b64u.encode(randomBytes(32)),
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      dekProof: b64u.encode(randomBytes(32)),
    });
    // Must reject with 403 dek_proof_invalid BEFORE verifying currentAuthKey
    expect(badDekAndBadPwd.status).toBe(403);
    expect(ApiErrorSchema.parse(await badDekAndBadPwd.json())).toEqual({
      error: 'dek_proof_invalid',
    });

    // Valid dekProof + wrong currentAuthKey still returns 401 invalid_credentials
    const goodDekBadPwd = await t.post('/api/auth/password/change', {
      currentAuthKey: b64u.encode(randomBytes(32)),
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      dekProof: body.dekProof,
    });
    expect(goodDekBadPwd.status).toBe(401);
    expect(ApiErrorSchema.parse(await goodDekBadPwd.json())).toEqual({
      error: 'invalid_credentials',
    });

    for (let i = 0; i < 3; i++) {
      const r = await t.post('/api/auth/password/change', {
        currentAuthKey: b64u.encode(randomBytes(32)),
        newAuthKey: b64u.encode(randomBytes(32)),
        newKdfSalt: b64u.encode(randomBytes(16)),
        newKdfParams: { ...KDF_DEFAULT },
        newWrappedDekPassword: fakeEnvelope(),
        dekProof: b64u.encode(randomBytes(32)),
      });
      expect(r.status).toBe(403);
    }
    const pwLimited = await t.post('/api/auth/password/change', {
      currentAuthKey: body.authKey,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      dekProof: body.dekProof,
    });
    expect(pwLimited.status).toBe(429);
    expect(ApiErrorSchema.parse(await pwLimited.json()).error).toBe('rate_limited');

    // recovery-code/rotate: 5 / 1 hr per userId
    for (let i = 0; i < 5; i++) {
      const r = await t.post('/api/recovery-code/rotate', {
        dekProof: b64u.encode(randomBytes(32)),
        recoverySalt: b64u.encode(randomBytes(16)),
        wrappedDekRecovery: fakeEnvelope(),
        recoveryCode: fakeRecoveryCode(),
      });
      expect(r.status).toBe(403);
    }
    const rotLimited = await t.post('/api/recovery-code/rotate', {
      dekProof: body.dekProof,
      recoverySalt: b64u.encode(randomBytes(16)),
      wrappedDekRecovery: fakeEnvelope(),
      recoveryCode: fakeRecoveryCode(),
    });
    expect(rotLimited.status).toBe(429);
    expect(ApiErrorSchema.parse(await rotLimited.json()).error).toBe('rate_limited');

    // device-reset/complete: 10 / 15 min per userId
    for (let i = 0; i < 10; i++) {
      const r = await t.post('/api/auth/device-reset/complete', {
        code: '00000000',
        dekProof: body.dekProof,
        newAuthKey: b64u.encode(randomBytes(32)),
        newKdfSalt: b64u.encode(randomBytes(16)),
        newKdfParams: { ...KDF_DEFAULT },
        newWrappedDekPassword: fakeEnvelope(),
      });
      expect(r.status).toBe(400);
    }
    const drLimited = await t.post('/api/auth/device-reset/complete', {
      code: '00000000',
      dekProof: body.dekProof,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
    });
    expect(drLimited.status).toBe(429);
    expect(ApiErrorSchema.parse(await drLimited.json()).error).toBe('rate_limited');

    // sync/pull: 300 / 60s per userId
    await t.db.insert(rateLimits).values({
      key: `sync-pull:${body.userId}`,
      windowStart: t.clock.now(),
      count: 300,
    });
    const pullLimited = await t.get('/api/sync/pull?since=0');
    expect(pullLimited.status).toBe(429);
    const pullErr = ApiErrorSchema.parse(await pullLimited.json());
    expect(pullErr.error).toBe('rate_limited');
    expect(pullErr.retryAfterSec).toBeGreaterThan(0);
    expect(pullLimited.headers.get('retry-after')).toBe(String(pullErr.retryAfterSec));
  });

  it('Fix #2b: enforces rate limits on 2fa/lost/confirm, recovery/complete per-email, and silent per-IP throttle on recovery/request & 2fa/lost/request', async () => {
    const t = await makeApp();

    // 2fa/lost/confirm: per-email (10/15m) & per-IP (15/15m)
    for (let i = 0; i < 10; i++) {
      const r = await t
        .withJar()
        .post(
          '/api/auth/2fa/lost/confirm',
          { email: 'lost-email-rl@example.com', code: '12345678' },
          { 'x-forwarded-for': `198.51.100.${i + 10}` },
        );
      expect(r.status).toBe(400);
    }
    const lostEmail11 = await t
      .withJar()
      .post(
        '/api/auth/2fa/lost/confirm',
        { email: 'lost-email-rl@example.com', code: '12345678' },
        { 'x-forwarded-for': '198.51.100.99' },
      );
    expect(lostEmail11.status).toBe(429);
    expect(ApiErrorSchema.parse(await lostEmail11.json()).error).toBe('rate_limited');

    for (let i = 0; i < 15; i++) {
      const r = await t
        .withJar()
        .post(
          '/api/auth/2fa/lost/confirm',
          { email: `lost-ip-${i}@example.com`, code: '12345678' },
          { 'x-forwarded-for': '203.0.113.66' },
        );
      expect(r.status).toBe(400);
    }
    const lostIp16 = await t
      .withJar()
      .post(
        '/api/auth/2fa/lost/confirm',
        { email: 'lost-ip-15@example.com', code: '12345678' },
        { 'x-forwarded-for': '203.0.113.66' },
      );
    expect(lostIp16.status).toBe(429);
    expect(ApiErrorSchema.parse(await lostIp16.json()).error).toBe('rate_limited');

    // recovery/complete: per-email (10/15m) across distinct IPs
    const recPayload = {
      email: 'rec-comp-rl@example.com',
      code: '12345678',
      requestId: randomUUID(),
      dekProof: b64u.encode(randomBytes(32)),
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      newRecoverySalt: b64u.encode(randomBytes(16)),
      newWrappedDekRecovery: fakeEnvelope(),
      newRecoveryCode: fakeRecoveryCode(),
    };
    for (let i = 0; i < 10; i++) {
      const r = await t.withJar().post('/api/auth/recovery/complete', recPayload, {
        'x-forwarded-for': `198.51.100.${i + 30}`,
      });
      expect(r.status).toBe(400);
    }
    const recComp11 = await t.withJar().post('/api/auth/recovery/complete', recPayload, {
      'x-forwarded-for': '198.51.100.98',
    });
    expect(recComp11.status).toBe(429);
    expect(ApiErrorSchema.parse(await recComp11.json()).error).toBe('rate_limited');

    // recovery/request: per-IP limit (10/15m) returns 204 silently and stops sending mail
    const recUser = t.withJar();
    const { body: recUserBody } = await onboardFull(recUser, 'rec-ip-target@example.com');
    await setupRecovery(recUser, recUserBody.dekProof);

    for (let i = 0; i < 10; i++) {
      const r = await t
        .withJar()
        .post(
          '/api/auth/recovery/request',
          { email: `dummy-rec-${i}@example.com` },
          { 'x-forwarded-for': '203.0.113.11' },
        );
      expect(r.status).toBe(204);
    }
    const mailsBeforeRec = t.mailer.sent.filter((m) => m.tag === 'recovery_code').length;
    const throttledRec = await t
      .withJar()
      .post(
        '/api/auth/recovery/request',
        { email: recUserBody.email },
        { 'x-forwarded-for': '203.0.113.11' },
      );
    expect(throttledRec.status).toBe(204);
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_code')).toHaveLength(mailsBeforeRec);

    // 2fa/lost/request: per-IP limit (10/15m) returns 204 silently and stops sending mail
    for (let i = 0; i < 10; i++) {
      const r = await t
        .withJar()
        .post(
          '/api/auth/2fa/lost/request',
          { email: `dummy-lost-${i}@example.com` },
          { 'x-forwarded-for': '203.0.113.22' },
        );
      expect(r.status).toBe(204);
    }
    const mailsBeforeLost = t.mailer.sent.filter((m) => m.tag === 'totp_lost_code').length;
    const throttledLost = await t
      .withJar()
      .post(
        '/api/auth/2fa/lost/request',
        { email: recUserBody.email },
        { 'x-forwarded-for': '203.0.113.22' },
      );
    expect(throttledLost.status).toBe(204);
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_lost_code')).toHaveLength(mailsBeforeLost);
  });

  it('Fix #3: caps auth request bodies at 64 KiB (Content-Length & chunked stream) and rejects oversized backupCode / wrappedDek', async () => {
    const t = await makeApp();
    const oversizedJson = JSON.stringify({
      email: 'big@example.com',
      authKey: 'A'.repeat(70 * 1024),
    });

    // With Content-Length header on /api/auth/login -> 413 payload_too_large
    const loginBigCl = await t.post('/api/auth/login', oversizedJson, {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(oversizedJson)),
    });
    expect(loginBigCl.status).toBe(413);
    expect(ApiErrorSchema.parse(await loginBigCl.json())).toEqual({
      error: 'payload_too_large',
    });

    // With Content-Length header on /api/auth/2fa/lost/confirm -> 413 payload_too_large
    const lostBigCl = await t.post('/api/auth/2fa/lost/confirm', oversizedJson, {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(oversizedJson)),
    });
    expect(lostBigCl.status).toBe(413);
    expect(ApiErrorSchema.parse(await lostBigCl.json())).toEqual({
      error: 'payload_too_large',
    });

    // Chunked stream WITHOUT Content-Length on /api/auth/login -> 413 payload_too_large
    const makeChunkedRequest = (path: string): Request => {
      const payload = new TextEncoder().encode(oversizedJson);
      let offset = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (offset >= payload.length) {
            controller.close();
            return;
          }
          const end = Math.min(offset + 4096, payload.length);
          controller.enqueue(payload.subarray(offset, end));
          offset = end;
        },
      });
      return new Request(`${t.config.publicOrigin}${path}`, {
        method: 'POST',
        headers: {
          Origin: t.config.publicOrigin,
          'Content-Type': 'application/json',
        },
        body: stream,
        duplex: 'half',
      } as RequestInit);
    };

    const loginChunked = await t.app.request(makeChunkedRequest('/api/auth/login'));
    expect(loginChunked.status).toBe(413);
    expect(ApiErrorSchema.parse(await loginChunked.json())).toEqual({
      error: 'payload_too_large',
    });

    const lostChunked = await t.app.request(makeChunkedRequest('/api/auth/2fa/lost/confirm'));
    expect(lostChunked.status).toBe(413);
    expect(ApiErrorSchema.parse(await lostChunked.json())).toEqual({
      error: 'payload_too_large',
    });

    // Oversized wrappedDekPassword.ct (> 256 chars) on /api/auth/register -> 400 invalid_input
    const bigWrapped = fakeAccount('big-wrap@example.com', {
      wrappedDekPassword: fakeEnvelope(256), // 256 bytes -> 342 b64url chars > 256
    });
    const regBigWrap = await t.post('/api/auth/register', bigWrapped);
    expect(regBigWrap.status).toBe(400);
    expect(ApiErrorSchema.parse(await regBigWrap.json())).toEqual({ error: 'invalid_input' });

    // Oversized backupCode (> 64 chars) on /api/auth/login -> 400 invalid_input
    const bigBackupRes = await t.post('/api/auth/login', {
      email: 'any@example.com',
      authKey: b64u.encode(randomBytes(32)),
      backupCode: 'A'.repeat(65),
    });
    expect(bigBackupRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await bigBackupRes.json())).toEqual({ error: 'invalid_input' });
  });

  it('Fix #4: unauthenticated code routes return uniform 400 invalid_code across 5 wrong attempts & expiry, and failing Mailer still returns 204', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'anti-enum@example.com');
    await setupRecovery(t, body.dekProof);

    // 1. recovery/start: 5 wrong attempts on existing vs unknown email -> identical 400 invalid_code,
    // and 6th attempt with the RIGHT code STILL returns 400 invalid_code (internal lockout intact!)
    expect(
      (await t.withJar().post('/api/auth/recovery/request', { email: body.email })).status,
    ).toBe(204);
    const recCode = lastCode(t.mailer, 'recovery_code');
    const wrongRec = recCode === '00000000' ? '11111111' : '00000000';

    for (let i = 0; i < 5; i++) {
      const existingRes = await t
        .withJar()
        .post(
          '/api/auth/recovery/start',
          { email: body.email, code: wrongRec },
          { 'x-forwarded-for': `198.51.100.${i + 1}` },
        );
      const unknownRes = await t
        .withJar()
        .post(
          '/api/auth/recovery/start',
          { email: 'ghost-start@example.com', code: wrongRec },
          { 'x-forwarded-for': `198.51.100.${i + 20}` },
        );
      expect(existingRes.status).toBe(400);
      expect(unknownRes.status).toBe(400);
      expect(await existingRes.json()).toEqual({ error: 'invalid_code' });
      expect(await unknownRes.json()).toEqual({ error: 'invalid_code' });
    }
    // 6th attempt with RIGHT code + TOTP -> STILL blocked internally with 400 invalid_code
    t.clock.advance(30_000);
    const blockedRight = await t
      .withJar()
      .post(
        '/api/auth/recovery/start',
        { email: body.email, code: recCode, totp: totpToken(totpSecret, t.clock.now()) },
        { 'x-forwarded-for': '198.51.100.90' },
      );
    expect(blockedRight.status).toBe(400);
    expect(ApiErrorSchema.parse(await blockedRight.json())).toEqual({ error: 'invalid_code' });

    // 2. recovery/complete: 5 wrong attempts -> uniform 400 invalid_code, then right code still blocked
    expect(
      (await t.withJar().post('/api/auth/recovery/request', { email: body.email })).status,
    ).toBe(204);
    const recCode2 = lastCode(t.mailer, 'recovery_code');
    const wrongRec2 = recCode2 === '00000000' ? '11111111' : '00000000';
    const baseComplete = {
      requestId: randomUUID(),
      dekProof: body.dekProof,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      newRecoverySalt: b64u.encode(randomBytes(16)),
      newWrappedDekRecovery: fakeEnvelope(),
      newRecoveryCode: fakeRecoveryCode(),
    };
    for (let i = 0; i < 5; i++) {
      const existingRes = await t
        .withJar()
        .post(
          '/api/auth/recovery/complete',
          { ...baseComplete, email: body.email, code: wrongRec2 },
          { 'x-forwarded-for': `203.0.113.${i + 1}` },
        );
      const unknownRes = await t
        .withJar()
        .post(
          '/api/auth/recovery/complete',
          { ...baseComplete, email: 'ghost-comp@example.com', code: wrongRec2 },
          { 'x-forwarded-for': `203.0.113.${i + 20}` },
        );
      expect(existingRes.status).toBe(400);
      expect(unknownRes.status).toBe(400);
      expect(await existingRes.json()).toEqual({ error: 'invalid_code' });
      expect(await unknownRes.json()).toEqual({ error: 'invalid_code' });
    }
    const compBlockedRight = await t
      .withJar()
      .post(
        '/api/auth/recovery/complete',
        { ...baseComplete, email: body.email, code: recCode2 },
        { 'x-forwarded-for': '203.0.113.90' },
      );
    expect(compBlockedRight.status).toBe(400);
    expect(ApiErrorSchema.parse(await compBlockedRight.json())).toEqual({ error: 'invalid_code' });

    // 3. 2fa/lost/confirm: 5 wrong attempts -> uniform 400 invalid_code, then right code still blocked; expiry -> 400 invalid_code
    expect(
      (await t.withJar().post('/api/auth/2fa/lost/request', { email: body.email })).status,
    ).toBe(204);
    const lostCode = lastCode(t.mailer, 'totp_lost_code');
    const wrongLost = lostCode === '00000000' ? '11111111' : '00000000';
    for (let i = 0; i < 5; i++) {
      const existingRes = await t
        .withJar()
        .post(
          '/api/auth/2fa/lost/confirm',
          { email: body.email, code: wrongLost },
          { 'x-forwarded-for': `192.0.2.${i + 1}` },
        );
      const unknownRes = await t
        .withJar()
        .post(
          '/api/auth/2fa/lost/confirm',
          { email: 'ghost-lost@example.com', code: wrongLost },
          { 'x-forwarded-for': `192.0.2.${i + 20}` },
        );
      expect(existingRes.status).toBe(400);
      expect(unknownRes.status).toBe(400);
      expect(await existingRes.json()).toEqual({ error: 'invalid_code' });
      expect(await unknownRes.json()).toEqual({ error: 'invalid_code' });
    }
    const lostBlockedRight = await t
      .withJar()
      .post(
        '/api/auth/2fa/lost/confirm',
        { email: body.email, code: lostCode },
        { 'x-forwarded-for': '192.0.2.90' },
      );
    expect(lostBlockedRight.status).toBe(400);
    expect(ApiErrorSchema.parse(await lostBlockedRight.json())).toEqual({ error: 'invalid_code' });

    // Expiry on 2fa/lost/confirm -> 400 invalid_code
    t.clock.advance(20 * 60_000);
    expect(
      (await t.withJar().post('/api/auth/2fa/lost/request', { email: body.email })).status,
    ).toBe(204);
    const expLostCode = lastCode(t.mailer, 'totp_lost_code');
    t.clock.advance(16 * 60_000);
    const expLostRes = await t.withJar().post('/api/auth/2fa/lost/confirm', {
      email: body.email,
      code: expLostCode,
    });
    expect(expLostRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await expLostRes.json())).toEqual({ error: 'invalid_code' });

    // 4. Failing Mailer on recovery/request & 2fa/lost/request still returns 204 and logs redacted event
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    t.clock.advance(65 * 60_000);
    const failingApp = createApp({
      config: t.config,
      db: t.db,
      mailer: {
        send: async () => {
          throw new Error('smtp_secret_password_boom');
        },
      },
      clock: t.clock,
      events: t.events,
    });

    const failRec = await failingApp.request('/api/auth/recovery/request', {
      method: 'POST',
      headers: {
        Origin: t.config.publicOrigin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: body.email }),
    });
    expect(failRec.status).toBe(204);

    const failLost = await failingApp.request('/api/auth/2fa/lost/request', {
      method: 'POST',
      headers: {
        Origin: t.config.publicOrigin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: body.email }),
    });
    expect(failLost.status).toBe(204);

    const logText = lines.join('');
    expect(logText).toContain('"event":"recovery_mail_error"');
    expect(logText).toContain('"event":"totp_lost_mail_error"');
    expect(logText).not.toContain('smtp_secret_password_boom');
    expect(logText).not.toContain(body.email);
  });

  it('Fix #5: recovery/complete after 7-day 2FA reset issues onboarding session (cannot bypass 2FA)', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'no-2fa-bypass@example.com');
    await setupRecovery(t, body.dekProof);

    // Trigger 7-day 2FA reset and complete via runMaintenance
    const pub = t.withJar();
    expect((await pub.post('/api/auth/2fa/lost/request', { email: body.email })).status).toBe(204);
    const lostCode = lastCode(t.mailer, 'totp_lost_code');
    expect(
      (await pub.post('/api/auth/2fa/lost/confirm', { email: body.email, code: lostCode })).status,
    ).toBe(200);

    t.clock.advance(7 * DAY_MS);
    const report = await runMaintenance({
      config: t.config,
      db: t.db,
      mailer: t.mailer,
      clock: t.clock,
      events: t.events,
    });
    expect(report.totpResetsCompleted).toBe(1);

    // Run recovery/request -> recovery/start -> recovery/complete
    expect((await pub.post('/api/auth/recovery/request', { email: body.email })).status).toBe(204);
    const recCode = lastCode(t.mailer, 'recovery_code');

    const startRes = await pub.post('/api/auth/recovery/start', {
      email: body.email,
      code: recCode,
    });
    expect(startRes.status).toBe(200);
    RecoveryStartResponse.parse(await startRes.json());

    const completeBody = {
      email: body.email,
      code: recCode,
      requestId: randomUUID(),
      dekProof: body.dekProof,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      newRecoverySalt: b64u.encode(randomBytes(16)),
      newWrappedDekRecovery: fakeEnvelope(),
      newRecoveryCode: fakeRecoveryCode(),
    };
    const completeRes = await pub.post('/api/auth/recovery/complete', completeBody);
    expect(completeRes.status).toBe(200);
    const completed = LoginResponse.parse(await completeRes.json());
    expect(completed).toEqual({ userId: body.userId, stage: 'onboarding' });

    // Session MUST be onboarding: /api/sync/pull -> 403 onboarding_required, /api/auth/2fa/setup -> 200
    const syncPull = await pub.get('/api/sync/pull?since=0');
    expect(syncPull.status).toBe(403);
    expect(ApiErrorSchema.parse(await syncPull.json())).toEqual({
      error: 'onboarding_required',
    });

    const setupRes = await pub.post('/api/auth/2fa/setup');
    expect(setupRes.status).toBe(200);
    TotpSetupResponse.parse(await setupRes.json());

    // Replay with same requestId MUST also return stage: 'onboarding'
    const replayClient = t.withJar();
    const replayRes = await replayClient.post('/api/auth/recovery/complete', completeBody);
    expect(replayRes.status).toBe(200);
    expect(LoginResponse.parse(await replayRes.json())).toEqual({
      userId: body.userId,
      stage: 'onboarding',
    });
    expect((await replayClient.get('/api/sync/pull?since=0')).status).toBe(403);
  });

  it('Fix #7: disconnects active SSE streams on logout, password/change, recovery/complete, device-reset/complete and enforces 10-connection cap', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'sse-revoke@example.com');
    await setupRecovery(t, body.dekProof);

    // Helper: login a fresh jar
    const loginDevice = async (authKey: string): Promise<TestApp> => {
      t.clock.advance(30_000);
      const dev = t.withJar();
      const res = await dev.post('/api/auth/login', {
        email: body.email,
        authKey,
        totp: totpToken(totpSecret, t.clock.now()),
      });
      expect(res.status).toBe(200);
      return dev;
    };

    // 1. Logout disconnects that session's SSE stream and it receives no subsequent 'changed' event
    const devA = await loginDevice(body.authKey);
    const sseA = await devA.get('/api/sync/events');
    expect(sseA.status).toBe(200);
    const readerA = requireReader(sseA);
    const helloA = await readChunkWithTimeout(readerA);
    expect(helloA.text).toContain('event: hello');

    expect((await devA.post('/api/auth/logout')).status).toBe(204);

    // Trigger a push from primary session `t`
    const pushAfterLogout = await t.post('/api/sync/push', {
      changes: [{ id: randomUUID(), baseSeq: 0, envelope: fakeEnvelope(), deleted: false }],
    });
    expect(pushAfterLogout.status).toBe(200);

    const afterLogoutChunk = await readChunkWithTimeout(readerA);
    expect(afterLogoutChunk.done).toBe(true);
    expect(afterLogoutChunk.text).not.toContain('event: changed');

    // 2. password/change disconnects OTHER sessions' SSE streams (keeps current session's SSE open)
    const devB = await loginDevice(body.authKey);
    const sseB = await devB.get('/api/sync/events');
    expect(sseB.status).toBe(200);
    const readerB = requireReader(sseB);
    expect((await readChunkWithTimeout(readerB)).text).toContain('event: hello');

    const ssePrimary = await t.get('/api/sync/events');
    expect(ssePrimary.status).toBe(200);
    const readerPrimary = requireReader(ssePrimary);
    expect((await readChunkWithTimeout(readerPrimary)).text).toContain('event: hello');

    const newAuthKey1 = b64u.encode(randomBytes(32));
    const pwRes = await t.post('/api/auth/password/change', {
      currentAuthKey: body.authKey,
      newAuthKey: newAuthKey1,
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      dekProof: body.dekProof,
    });
    expect(pwRes.status).toBe(204);

    // Push from primary session: devB stream closed without 'changed', primary still receives 'changed'
    expect(
      (
        await t.post('/api/sync/push', {
          changes: [{ id: randomUUID(), baseSeq: 0, envelope: fakeEnvelope(), deleted: false }],
        })
      ).status,
    ).toBe(200);

    const chunkB = await readChunkWithTimeout(readerB);
    expect(chunkB.done).toBe(true);
    expect(chunkB.text).not.toContain('event: changed');

    const chunkPrimary = await readChunkWithTimeout(readerPrimary);
    expect(chunkPrimary.done).toBe(false);
    expect(chunkPrimary.text).toContain('event: changed');
    await readerPrimary.cancel();

    // 3. device-reset/complete disconnects OTHER sessions' SSE streams
    const devC = await loginDevice(newAuthKey1);
    const sseC = await devC.get('/api/sync/events');
    expect(sseC.status).toBe(200);
    const readerC = requireReader(sseC);
    expect((await readChunkWithTimeout(readerC)).text).toContain('event: hello');

    expect((await t.post('/api/auth/device-reset/request')).status).toBe(204);
    const drCode = lastCode(t.mailer, 'device_reset_code');
    const newAuthKey2 = b64u.encode(randomBytes(32));
    expect(
      (
        await t.post('/api/auth/device-reset/complete', {
          code: drCode,
          dekProof: body.dekProof,
          newAuthKey: newAuthKey2,
          newKdfSalt: b64u.encode(randomBytes(16)),
          newKdfParams: { ...KDF_DEFAULT },
          newWrappedDekPassword: fakeEnvelope(),
        })
      ).status,
    ).toBe(204);
    expect((await readChunkWithTimeout(readerC)).done).toBe(true);

    // 4. recovery/complete disconnects ALL previous SSE streams
    const sseBeforeRec = await t.get('/api/sync/events');
    expect(sseBeforeRec.status).toBe(200);
    const readerBeforeRec = requireReader(sseBeforeRec);
    expect((await readChunkWithTimeout(readerBeforeRec)).text).toContain('event: hello');

    const pub = t.withJar();
    expect((await pub.post('/api/auth/recovery/request', { email: body.email })).status).toBe(204);
    const recCode = lastCode(t.mailer, 'recovery_code');
    t.clock.advance(30_000);
    expect(
      (
        await pub.post('/api/auth/recovery/start', {
          email: body.email,
          code: recCode,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await pub.post('/api/auth/recovery/complete', {
          email: body.email,
          code: recCode,
          requestId: randomUUID(),
          dekProof: body.dekProof,
          newAuthKey: b64u.encode(randomBytes(32)),
          newKdfSalt: b64u.encode(randomBytes(16)),
          newKdfParams: { ...KDF_DEFAULT },
          newWrappedDekPassword: fakeEnvelope(),
          newRecoverySalt: b64u.encode(randomBytes(16)),
          newWrappedDekRecovery: fakeEnvelope(),
          newRecoveryCode: fakeRecoveryCode(),
        })
      ).status,
    ).toBe(200);
    expect((await readChunkWithTimeout(readerBeforeRec)).done).toBe(true);

    // 5. Max 10 concurrent SSE connections per userId -> 11th returns 429 rate_limited
    const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
    try {
      for (let i = 0; i < 10; i++) {
        const res = await pub.get('/api/sync/events');
        expect(res.status).toBe(200);
        const reader = requireReader(res);
        readers.push(reader);
        expect((await readChunkWithTimeout(reader)).text).toContain('event: hello');
      }

      const eleventh = await pub.get('/api/sync/events');
      expect(eleventh.status).toBe(429);
      expect(ApiErrorSchema.parse(await eleventh.json()).error).toBe('rate_limited');

      // Closing one frees a slot
      const popped = readers.pop();
      if (popped) {
        await popped.cancel();
      }
      const reopened = await pub.get('/api/sync/events');
      expect(reopened.status).toBe(200);
      const reopenedReader = requireReader(reopened);
      readers.push(reopenedReader);
      expect((await readChunkWithTimeout(reopenedReader)).text).toContain('event: hello');
    } finally {
      await Promise.all(readers.map((r) => r.cancel()));
    }
  });

  it.each([
    ['/api/auth/recovery/request', 'recovery_code'],
    ['/api/auth/2fa/lost/request', 'totp_lost_code'],
  ] as const)(
    '%s answers after the same 400 ms floor for existing and unknown accounts, mail off the response path',
    async (path, tag) => {
      const t = await createTestApp();
      try {
        const { body } = await onboardFull(t, 'floor@example.com');
        // Recovery mail only goes to accounts with a recovery kit set.
        await t.db
          .update(users)
          .set({ recoverySetAt: t.clock.now() })
          .where(eq(users.id, body.userId));
        t.mailer.clear();

        const timeOf = async (email: string): Promise<number> => {
          const start = t.latency.now();
          const res = await t.withJar().post(path, { email });
          expect(res.status).toBe(204);
          return t.latency.now() - start;
        };

        const existing = await timeOf(body.email);
        const unknown = await timeOf('nobody-here@example.com');
        expect(existing).toBe(400);
        expect(unknown).toBe(400);
        expect(t.latency.sleeps).toHaveLength(2);
        await vi.waitFor(() => expect(t.mailer.sent.filter((m) => m.tag === tag)).toHaveLength(1));
      } finally {
        await t.close();
      }
    },
  );

  it('a failing mailer does not fail the anti-enumeration request', async () => {
    const t = await createTestApp();
    try {
      const { body } = await onboardFull(t, 'mailfail@example.com');
      vi.spyOn(t.mailer, 'send').mockRejectedValue(new Error('smtp down'));
      const res = await t.withJar().post('/api/auth/recovery/request', { email: body.email });
      expect(res.status).toBe(204);
    } finally {
      await t.close();
    }
  });
});
