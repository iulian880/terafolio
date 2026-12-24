import { randomUUID } from 'node:crypto';
import { ApiErrorSchema, b64u, KDF_DEFAULT, MeResponse, PreloginResponse } from '@terafolio/shared';
import { hash, verify } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { audit } from '../src/audit.js';
import { checkCode, issueCode } from '../src/auth/email-codes.js';
import { AUTH_HASH_PARAMS, hashAuthKey, verifyAuthKey } from '../src/auth/register.js';
import { createSession, revokeSessions, upgradeSession } from '../src/auth/session.js';
import { withUser } from '../src/db/client.js';
import { auditEvents, sessions, totpResetRequests, users } from '../src/db/schema.js';
import { sha256 } from '../src/security/server-crypto.js';
import { fakeAccount, lastCode, registerAndVerify } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('Auth: register, verify-email, prelogin, sessions, me, logout', () => {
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

  it('register -> onboarding session, verify email via code, me reflects it', async () => {
    const t = await makeApp();
    const body = fakeAccount('ana@example.com');
    const r = await t.post('/api/auth/register', body);
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ stage: 'onboarding' });

    const setCookies = r.headers.getSetCookie();
    const sessionCookie = setCookies.find((c) => c.startsWith('__Host-terafolio_session='));
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('Secure');
    expect(sessionCookie).toContain('SameSite=Strict');
    expect(sessionCookie).toContain('Path=/');

    const meBefore = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(meBefore).toMatchObject({
      userId: body.userId,
      email: 'ana@example.com',
      stage: 'onboarding',
      emailVerified: false,
      totpEnabled: false,
      recoverySet: false,
      kdfSalt: body.kdfSalt,
      kdfParams: KDF_DEFAULT,
      pendingTotpReset: null,
    });

    const code = lastCode(t.mailer, 'verify');
    const verRes = await t.post('/api/auth/verify-email', { code });
    expect(verRes.status).toBe(200);
    expect(await verRes.json()).toEqual({ ok: true });

    const me = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(me).toMatchObject({
      userId: body.userId,
      email: 'ana@example.com',
      stage: 'onboarding',
      emailVerified: true,
      totpEnabled: false,
      recoverySet: false,
      pendingTotpReset: null,
    });

    // Reusing the same code fails (single-use)
    const reuseRes = await t.post('/api/auth/verify-email', { code });
    expect(reuseRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await reuseRes.json())).toEqual({ error: 'invalid_code' });
  });

  it('normalizes email: prelogin salt identical and duplicate register is email_taken', async () => {
    const t = await makeApp();
    const t2 = t.withJar();

    const account = fakeAccount(' Ana@Example.com ');
    const r1 = await t.post('/api/auth/register', account);
    expect(r1.status).toBe(201);

    const s1 = PreloginResponse.parse(
      await (await t.post('/api/auth/prelogin', { email: 'ana@example.com' })).json(),
    );
    const s2 = PreloginResponse.parse(
      await (await t.post('/api/auth/prelogin', { email: 'ANA@example.com' })).json(),
    );
    expect(s1.kdfSalt).toBe(account.kdfSalt);
    expect(s1.kdfSalt).toBe(s2.kdfSalt);
    expect(s1.kdfParams).toEqual(KDF_DEFAULT);

    const dup = await t2.post('/api/auth/register', fakeAccount('ana@example.com'));
    expect(dup.status).toBe(409);
    expect(ApiErrorSchema.parse(await dup.json())).toEqual({ error: 'email_taken' });

    // Duplicate userId with different email returns 409 conflict
    const dupId = await t2.post(
      '/api/auth/register',
      fakeAccount('alt@example.com', { userId: account.userId }),
    );
    expect(dupId.status).toBe(409);
    expect(ApiErrorSchema.parse(await dupId.json())).toEqual({ error: 'conflict' });
  });

  it('prelogin for unknown email is deterministic and indistinguishable in shape', async () => {
    const t = await makeApp();
    const r1 = await t.post('/api/auth/prelogin', { email: 'necunoscut@example.com' });
    const r2 = await t.post('/api/auth/prelogin', { email: '  NECUNOSCUT@Example.com ' });
    const r3 = await t.post('/api/auth/prelogin', { email: 'alt-necunoscut@example.com' });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(200);

    const p1 = PreloginResponse.parse(await r1.json());
    const p2 = PreloginResponse.parse(await r2.json());
    const p3 = PreloginResponse.parse(await r3.json());

    expect(p1).toEqual(p2);
    expect(p1.kdfParams).toEqual(KDF_DEFAULT);
    expect(b64u.decode(p1.kdfSalt)).toHaveLength(16);
    expect(p1.kdfSalt).not.toBe(p3.kdfSalt);
  });

  it('rejects weak kdfParams', async () => {
    const t = await makeApp();
    const weak = fakeAccount('weak@example.com', {
      kdfParams: { ...KDF_DEFAULT, m: 1024 },
    });
    const res = await t.post('/api/auth/register', weak);
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'invalid_input' });
  });

  it('wrong code 5 times -> too_many_attempts even with right code', async () => {
    const t = await makeApp();
    await t.post('/api/auth/register', fakeAccount('attempts@example.com'));
    const rightCode = lastCode(t.mailer, 'verify');
    const wrongCode = rightCode === '00000000' ? '11111111' : '00000000';

    for (let i = 0; i < 4; i++) {
      const r = await t.post('/api/auth/verify-email', { code: wrongCode });
      expect(r.status).toBe(400);
      expect(ApiErrorSchema.parse(await r.json())).toEqual({ error: 'invalid_code' });
    }

    const fifth = await t.post('/api/auth/verify-email', { code: wrongCode });
    expect(fifth.status).toBe(400);
    expect(ApiErrorSchema.parse(await fifth.json())).toEqual({ error: 'too_many_attempts' });

    const withRight = await t.post('/api/auth/verify-email', { code: rightCode });
    expect(withRight.status).toBe(400);
    expect(ApiErrorSchema.parse(await withRight.json())).toEqual({ error: 'too_many_attempts' });
  });

  it('code expires after 15 minutes', async () => {
    const t = await makeApp();
    await t.post('/api/auth/register', fakeAccount('expire@example.com'));
    const code = lastCode(t.mailer, 'verify');

    t.clock.advance(15 * 60_000 + 1);

    const res = await t.post('/api/auth/verify-email', { code });
    expect(res.status).toBe(400);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'code_expired' });
  });

  it('onboarding session cannot call full-only routes', async () => {
    const t = await makeApp();
    await registerAndVerify(t, 'onboard@example.com');

    const res = await t.get('/api/__test/full');
    expect(res.status).toBe(403);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'onboarding_required' });
  });

  it('session idle expiry after 30 days', async () => {
    const t = await makeApp();
    await t.post('/api/auth/register', fakeAccount('idle@example.com'));

    expect((await t.get('/api/auth/me')).status).toBe(200);

    t.clock.advance(30 * DAY_MS + 1);

    const res = await t.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'unauthorized' });
  });

  it('session absolute expiry after 90 days even with periodic activity', async () => {
    const t = await makeApp();
    await t.post('/api/auth/register', fakeAccount('abs@example.com'));

    // Touch session every 20 days (days 20, 40, 60, 80) — slides idle window, never exceeds 30d idle
    for (let i = 0; i < 4; i++) {
      t.clock.advance(20 * DAY_MS);
      const okRes = await t.get('/api/auth/me');
      expect(okRes.status).toBe(200);
    }

    // Now at day 80; advancing 10d + 1ms crosses 90d absolute limit (even though idle is only 10d)
    t.clock.advance(10 * DAY_MS + 1);
    const expiredRes = await t.get('/api/auth/me');
    expect(expiredRes.status).toBe(401);
    expect(ApiErrorSchema.parse(await expiredRes.json())).toEqual({ error: 'unauthorized' });
  });

  it('logout revokes session and clears cookie so subsequent me returns 401', async () => {
    const t = await makeApp();
    const reg = await t.post('/api/auth/register', fakeAccount('logout@example.com'));
    const rawCookie = reg.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-terafolio_session='))
      ?.split(';')[0];
    expect(rawCookie).toBeDefined();

    const out = await t.post('/api/auth/logout');
    expect(out.status).toBe(204);
    const clearHeader = out.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-terafolio_session='));
    expect(clearHeader).toBeDefined();
    expect(clearHeader).toContain('Max-Age=0');

    // Jar no longer sends cookie -> 401
    expect((await t.get('/api/auth/me')).status).toBe(401);

    // Even replaying the old cookie explicitly -> 401 because session is revoked in DB
    const replay = await t.get('/api/auth/me', { Cookie: rawCookie });
    expect(replay.status).toBe(401);
    expect(ApiErrorSchema.parse(await replay.json())).toEqual({ error: 'unauthorized' });
  });

  it('verify-email/resend invalidates old code and enforces 3/hour rate limit', async () => {
    const t = await makeApp();
    await t.post('/api/auth/register', fakeAccount('resend@example.com'));
    const code1 = lastCode(t.mailer, 'verify');

    const r1 = await t.post('/api/auth/verify-email/resend');
    expect(r1.status).toBe(204);
    const code2 = lastCode(t.mailer, 'verify');

    // Previous code is invalidated
    const oldRes = await t.post('/api/auth/verify-email', { code: code1 });
    expect(oldRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await oldRes.json())).toEqual({ error: 'invalid_code' });

    const r2 = await t.post('/api/auth/verify-email/resend');
    expect(r2.status).toBe(204);
    const r3 = await t.post('/api/auth/verify-email/resend');
    expect(r3.status).toBe(204);

    // 4th resend within the hour -> 429 rate_limited
    const r4 = await t.post('/api/auth/verify-email/resend');
    expect(r4.status).toBe(429);
    const errBody = ApiErrorSchema.parse(await r4.json());
    expect(errBody.error).toBe('rate_limited');
    expect(errBody.retryAfterSec).toBeGreaterThan(0);
    expect(Number(r4.headers.get('retry-after'))).toBeGreaterThan(0);

    // Latest code (from r3) works, code2 was invalidated
    const codeLatest = lastCode(t.mailer, 'verify');
    if (code2 !== codeLatest) {
      const stale = await t.post('/api/auth/verify-email', { code: code2 });
      expect(stale.status).toBe(400);
    }
    const ok = await t.post('/api/auth/verify-email', { code: codeLatest });
    expect(ok.status).toBe(200);
  });

  it('logs never contain the verify code, authKey, dekProof, or session cookie', async () => {
    const t = await makeApp();
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    const body = fakeAccount('noleak@example.com');
    const reg = await t.post('/api/auth/register', body);
    expect(reg.status).toBe(201);

    const code = lastCode(t.mailer, 'verify');
    const sessionToken = reg.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-terafolio_session='))
      ?.split(';')[0]
      ?.slice('__Host-terafolio_session='.length);
    expect(sessionToken).toBeTruthy();

    expect((await t.post('/api/auth/verify-email', { code })).status).toBe(200);
    expect((await t.get('/api/auth/me')).status).toBe(200);

    const allLogs = lines.join('');
    expect(allLogs).not.toContain(code);
    expect(allLogs).not.toContain(body.authKey);
    expect(allLogs).not.toContain(body.dekProof);
    if (sessionToken) {
      expect(allLogs).not.toContain(sessionToken);
    }
  });

  it('disabled user session is rejected with 401 unauthorized', async () => {
    const t = await makeApp();
    const body = fakeAccount('disabled@example.com');
    expect((await t.post('/api/auth/register', body)).status).toBe(201);

    await t.db.update(users).set({ disabledAt: t.clock.now() }).where(eq(users.id, body.userId));

    const res = await t.get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'unauthorized' });
  });

  it('register enforces 5/hour per IP rate limit', async () => {
    const t = await makeApp();
    for (let i = 0; i < 5; i++) {
      const client = t.withJar();
      const res = await client.post('/api/auth/register', fakeAccount(`u${i}@example.com`), {
        'x-forwarded-for': '203.0.113.42',
      });
      expect(res.status).toBe(201);
    }
    const sixth = await t.withJar().post('/api/auth/register', fakeAccount('u5@example.com'), {
      'x-forwarded-for': '203.0.113.42',
    });
    expect(sixth.status).toBe(429);
    expect(ApiErrorSchema.parse(await sixth.json()).error).toBe('rate_limited');
  });

  it('uses rightmost X-Forwarded-For entry for rate limiting and session ip_trunc (prevents IP spoofing)', async () => {
    const t = await makeApp();
    const firstAccount = fakeAccount('xff0@example.com');

    for (let i = 0; i < 5; i++) {
      const account = i === 0 ? firstAccount : fakeAccount(`xff${i}@example.com`);
      const res = await t.withJar().post('/api/auth/register', account, {
        'x-forwarded-for': `198.51.100.${i + 1}, 203.0.113.42`,
      });
      expect(res.status).toBe(201);
    }

    const storedSessions = await t.db
      .select({ ipTrunc: sessions.ipTrunc })
      .from(sessions)
      .where(eq(sessions.userId, firstAccount.userId));
    expect(storedSessions).toHaveLength(1);
    expect(storedSessions[0]?.ipTrunc).toBe('203.0.113.0');

    // 6th request with a different spoofed leftmost IP but same proxy-appended rightmost IP is rate-limited
    const sixth = await t.withJar().post('/api/auth/register', fakeAccount('xff5@example.com'), {
      'x-forwarded-for': '198.51.100.99, 203.0.113.42, ',
    });
    expect(sixth.status).toBe(429);
    expect(ApiErrorSchema.parse(await sixth.json()).error).toBe('rate_limited');
  });

  it('stores Argon2id hash of raw 32-byte authKey and sha256 of raw 32-byte dekProof (Ruling 2)', async () => {
    const t = await makeApp();
    // Explicitly include non-UTF-8 bytes (0xff, 0xfe, 0x80, 0x00) in authKey
    const rawAuthKey = Buffer.alloc(32, 0xab);
    rawAuthKey[0] = 0xff;
    rawAuthKey[1] = 0xfe;
    rawAuthKey[2] = 0x80;
    rawAuthKey[3] = 0x00;
    const body = fakeAccount('crypto@example.com', {
      authKey: b64u.encode(rawAuthKey),
    });
    expect((await t.post('/api/auth/register', body)).status).toBe(201);

    const rows = await t.db
      .select({
        authHash: users.authHash,
        dekProofHash: users.dekProofHash,
      })
      .from(users)
      .where(eq(users.id, body.userId));

    const user = rows[0];
    expect(user).toBeDefined();
    expect(user?.authHash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyAuthKey(user?.authHash ?? '', body.authKey)).toBe(true);

    // 1-bit flip in authKey fails verification
    const wrongRaw = Buffer.from(rawAuthKey);
    wrongRaw[0] = (wrongRaw[0] ?? 0) ^ 0x01;
    expect(await verifyAuthKey(user?.authHash ?? '', b64u.encode(wrongRaw))).toBe(false);

    // Cross-check PHC compatibility against @node-rs/argon2's own verify() using ASCII 32-byte key
    const asciiKey = Buffer.from('0123456789abcdef0123456789abcdef', 'ascii');
    const asciiHash = await hashAuthKey(b64u.encode(asciiKey));
    expect(await verify(asciiHash, asciiKey)).toBe(true);
    expect(await verifyAuthKey(asciiHash, b64u.encode(asciiKey))).toBe(true);

    // dek_proof_hash is sha256 of raw 32-byte dekProof
    expect(
      Buffer.compare(user?.dekProofHash ?? Buffer.alloc(0), sha256(b64u.decode(body.dekProof))),
    ).toBe(0);
  });

  it('audit() writes inside withUser under RLS, checkCode supports replay_ok, revokeSessions honors exceptId, me reports pendingTotpReset', async () => {
    const t = await makeApp();
    const { body } = await registerAndVerify(t, 'audit@example.com');

    const longUa = 'Mozilla/5.0 ' + 'x'.repeat(300);
    await audit(t.db, body.userId, 'login', { ip: '198.51.100.77', ua: longUa }, t.clock.now());

    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      userId: body.userId,
      type: 'login',
      ipTrunc: '198.51.100.0',
    });
    expect(events[0]?.userAgent).toHaveLength(256);

    // checkCode consume: false then consume: true with requestId then replay_ok
    const recCode = await issueCode(
      t.db,
      t.config.serverHmacSecret,
      body.userId,
      'recovery',
      t.clock.now(),
    );
    const reqId = randomUUID();
    expect(
      await checkCode(
        t.db,
        t.config.serverHmacSecret,
        body.userId,
        'recovery',
        recCode,
        t.clock.now(),
        {
          consume: false,
        },
      ),
    ).toBe('ok');
    expect(
      await checkCode(
        t.db,
        t.config.serverHmacSecret,
        body.userId,
        'recovery',
        recCode,
        t.clock.now(),
        {
          consume: true,
          requestId: reqId,
        },
      ),
    ).toBe('ok');
    expect(
      await checkCode(
        t.db,
        t.config.serverHmacSecret,
        body.userId,
        'recovery',
        recCode,
        t.clock.now(),
        {
          consume: true,
          requestId: reqId,
        },
      ),
    ).toBe('replay_ok');
    // Wrong code with same requestId is NOT replay_ok
    expect(
      await checkCode(
        t.db,
        t.config.serverHmacSecret,
        body.userId,
        'recovery',
        recCode === '00000000' ? '11111111' : '00000000',
        t.clock.now(),
        { consume: true, requestId: reqId },
      ),
    ).toBe('invalid');

    // pendingTotpReset appears in /api/auth/me
    const effectiveAt = new Date(t.clock.now().getTime() + 7 * DAY_MS);
    await t.db.insert(totpResetRequests).values({
      id: randomUUID(),
      userId: body.userId,
      requestedAt: t.clock.now(),
      effectiveAt,
    });
    const meWithReset = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(meWithReset.pendingTotpReset).toEqual({ effectiveAt: effectiveAt.toISOString() });

    // upgradeSession allows access to /api/__test/full and rejects onboarding-only routes with 403 forbidden
    const userSessions = await t.db
      .select({ id: sessions.id, rememberDevice: sessions.rememberDevice })
      .from(sessions)
      .where(eq(sessions.userId, body.userId));
    expect(userSessions).toHaveLength(1);
    const [primary] = userSessions;
    if (!primary) throw Error('Missing onboarding session');
    const primarySessionId = primary.id;
    await upgradeSession(t.db, primary, t.clock.now());

    const fullOk = await t.get('/api/__test/full');
    expect(fullOk.status).toBe(200);
    expect(await fullOk.json()).toEqual({ ok: true });

    const onboardingOnly = await t.post('/api/auth/verify-email', { code: '12345678' });
    expect(onboardingOnly.status).toBe(403);
    expect(ApiErrorSchema.parse(await onboardingOnly.json())).toEqual({ error: 'forbidden' });

    // revokeSessions with exceptId revokes other sessions while keeping primary alive
    const otherToken = await createSession(
      t.db,
      body.userId,
      'full',
      { ip: '198.51.100.2', ua: 'OtherDevice' },
      t.clock.now(),
    );
    await revokeSessions(t.db, body.userId, primarySessionId, t.clock.now());
    expect((await t.get('/api/auth/me')).status).toBe(200);
    const otherMe = await t.withJar().get('/api/auth/me', {
      Cookie: `__Host-terafolio_session=${otherToken}`,
    });
    expect(otherMe.status).toBe(401);
  });
  it('hashAuthKey pins explicit Argon2id params and old default-param hashes still verify', async () => {
    expect(AUTH_HASH_PARAMS).toEqual({ memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const key = b64u.encode(new Uint8Array(32).fill(7));
    const h = await hashAuthKey(key);
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyAuthKey(h, key)).toBe(true);

    // A hash written before the params were pinned (library defaults) still verifies.
    const legacy = await hash(Buffer.from(new Uint8Array(32).fill(7)), { algorithm: 2 });
    expect(await verifyAuthKey(legacy, key)).toBe(true);
    expect(await verifyAuthKey(legacy, b64u.encode(new Uint8Array(32).fill(8)))).toBe(false);
  });
});
