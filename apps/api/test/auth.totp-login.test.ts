import { randomBytes } from 'node:crypto';
import {
  ApiErrorSchema,
  b64u,
  LoginResponse,
  MeResponse,
  TotpConfirmResponse,
  TotpSetupResponse,
  UnlockResponse,
} from '@terafolio/shared';
import { eq } from 'drizzle-orm';
import * as OTPAuth from 'otpauth';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeBackupCode } from '../src/auth/backup-codes.js';
import { createSession } from '../src/auth/session.js';
import { withUser } from '../src/db/client.js';
import { auditEvents, totpBackupCodes, users } from '../src/db/schema.js';
import { hmac, openServer, sealServer, totpAad } from '../src/security/server-crypto.js';
import { fakeAccount, onboardFull, registerAndVerify, totpToken } from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const BACKUP_CODE_RE = /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;

describe('Auth: 2FA obligatoriu, coduri de rezervă, login, unlock', () => {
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

  it('full onboarding: setup → confirm upgrades session and returns 10 backup codes', async () => {
    const t = await makeApp();
    const account = fakeAccount('onboard2fa@example.com');

    // Register without verifying email: 2fa/setup must be forbidden
    const registration = await t.post('/api/auth/register', { ...account, rememberDevice: '90' });
    expect(registration.status).toBe(201);
    expect(registration.headers.get('set-cookie')).not.toContain('Max-Age');
    const beforeVerify = await t.post('/api/auth/2fa/setup');
    expect(beforeVerify.status).toBe(403);
    expect(ApiErrorSchema.parse(await beforeVerify.json())).toEqual({ error: 'forbidden' });

    // Confirm without pending setup -> 400 invalid_input
    const confirmBeforeSetup = await t.post('/api/auth/2fa/confirm', { totp: '123456' });
    expect(confirmBeforeSetup.status).toBe(400);
    expect(ApiErrorSchema.parse(await confirmBeforeSetup.json())).toEqual({
      error: 'invalid_input',
    });

    // Verify email and run setup
    const verifyMsg = t.mailer.sent.find((m) => m.tag === 'verify');
    const code = verifyMsg?.text.match(/(\d{8})/)?.[1];
    expect(code).toBeDefined();
    expect((await t.post('/api/auth/verify-email', { code })).status).toBe(200);

    const setupRes = await t.post('/api/auth/2fa/setup');
    expect(setupRes.status).toBe(200);
    const setup = TotpSetupResponse.parse(await setupRes.json());
    expect(setup.secret.length).toBeGreaterThanOrEqual(32);

    const parsedUri = OTPAuth.URI.parse(setup.otpauthUri);
    expect(parsedUri).toBeInstanceOf(OTPAuth.TOTP);
    const parsedTotp = parsedUri as OTPAuth.TOTP;
    expect(parsedTotp.issuer).toBe('Terafolio');
    expect(parsedTotp.label).toBe('onboard2fa@example.com');
    expect(parsedTotp.algorithm).toBe('SHA1');
    expect(parsedTotp.digits).toBe(6);
    expect(parsedTotp.period).toBe(30);
    expect(parsedTotp.secret.base32).toBe(setup.secret);

    // Wrong confirm code -> 400 invalid_code
    const validToken = totpToken(setup.secret, t.clock.now());
    const wrongToken = validToken === '000000' ? '111111' : '000000';
    const badConfirm = await t.post('/api/auth/2fa/confirm', { totp: wrongToken });
    expect(badConfirm.status).toBe(400);
    expect(ApiErrorSchema.parse(await badConfirm.json())).toEqual({ error: 'invalid_code' });

    // Valid confirm upgrades session and returns 10 Crockford backup codes
    const confirmRes = await t.post('/api/auth/2fa/confirm', { totp: validToken });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.headers.get('set-cookie')).toContain('Max-Age=7776000');
    const confirmed = TotpConfirmResponse.parse(await confirmRes.json());
    expect(confirmed.backupCodes).toHaveLength(10);
    expect(new Set(confirmed.backupCodes).size).toBe(10);
    for (const bc of confirmed.backupCodes) {
      expect(bc).toMatch(BACKUP_CODE_RE);
    }

    // Session is now 'full'
    expect((await t.get('/api/__test/full')).status).toBe(200);
    const me = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(me).toMatchObject({
      userId: account.userId,
      stage: 'full',
      emailVerified: true,
      totpEnabled: true,
    });

    // Audit event '2fa_configurat' was recorded
    const events = await withUser(t.db, account.userId, (tx) => tx.select().from(auditEvents));
    expect(events.some((e) => e.type === '2fa_configurat')).toBe(true);
  });

  it.each(['30', '90', 'always'] as const)(
    'remember device %s expires or renews on return',
    async (rememberDevice) => {
      const t = await makeApp();
      const { body, totpSecret } = await onboardFull(t, 'return@example.com');
      t.clock.advance(30_000);
      const client = t.withJar();
      const credentials = {
        email: body.email,
        authKey: body.authKey,
        totp: totpToken(totpSecret, t.clock.now()),
      };
      expect(
        (await client.post('/api/auth/login', { ...credentials, rememberDevice: 'never-expire' }))
          .status,
      ).toBe(400);
      const res = await client.post('/api/auth/login', { ...credentials, rememberDevice });
      expect(res.status).toBe(200);
      const days = rememberDevice === 'always' ? 365 : Number(rememberDevice);
      const ttl = 'Max-Age=' + days * 86400;
      expect(res.headers.get('set-cookie')).toContain(ttl);
      t.clock.advance((days - 1) * 86400000);
      const me = await client.get('/api/auth/me');
      expect(me.status).toBe(200);
      expect(await me.json()).toMatchObject({ rememberDevice });
      t.clock.advance(86400000);
      if (rememberDevice === 'always') {
        expect(me.headers.get('set-cookie')).toContain(ttl);
        expect((await client.get('/api/auth/me')).status).toBe(200);
        expect((await client.post('/api/auth/logout')).headers.get('set-cookie')).toContain(
          'Max-Age=0',
        );
      } else {
        expect(me.headers.get('set-cookie')).toBeNull();
      }
      expect((await client.get('/api/auth/me')).status).toBe(401);
    },
  );

  it('allows password-only access after email proof and revokes it on first enrollment', async () => {
    const t = await makeApp();
    const body = fakeAccount('optional@example.com');
    await t.post('/api/auth/register', body);
    const shortcut = '/api/auth/unlock/device';
    expect((await t.post(shortcut, {})).status).toBe(403);
    const code = t.mailer.sent.find((m) => m.tag === 'verify')?.text.match(/(\d{8})/)?.[1];
    expect((await t.post('/api/auth/verify-email', { code, skipTotp: true })).status).toBe(200);
    expect(await (await t.get('/api/auth/me')).json()).toMatchObject({
      stage: 'full',
      totpEnabled: false,
      emailVerified: true,
    });
    const other = t.withJar();
    const creds = { email: body.email, authKey: body.authKey };
    const logins = async () =>
      (
        await t.db.select({ count: users.loginCount }).from(users).where(eq(users.id, body.userId))
      )[0]?.count;
    expect(await logins()).toBe(0);
    expect(await (await other.post('/api/auth/login', creds)).json()).toMatchObject({
      stage: 'full',
      wrappedDekPassword: body.wrappedDekPassword,
    });
    const device = await t.post(shortcut, {});
    expect(device.headers.get('cache-control')).toContain('no-store');
    const binding = await device.json();
    expect(binding).toMatchObject({
      userId: body.userId,
      salt: expect.stringMatching(/^[\w-]{43}$/),
    });
    expect(await (await t.post(shortcut, {})).json()).toEqual(binding);
    expect(await (await other.post(shortcut, {})).json()).not.toEqual(binding);
    expect((await t.post('/api/auth/2fa/setup', {})).status).toBe(401);
    const res = await t.post('/api/auth/2fa/setup', { authKey: body.authKey });
    const setup = TotpSetupResponse.parse(await res.json());
    expect(
      (await t.post('/api/auth/2fa/confirm', { totp: totpToken(setup.secret, t.clock.now()) }))
        .status,
    ).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect((await other.post(shortcut, {})).status).toBe(401);
    expect((await t.withJar().post('/api/auth/login', { ...creds, skipTotp: true })).status).toBe(
      401,
    );
    expect((await t.get('/api/auth/me')).status).toBe(200);
    expect(await logins()).toBe(1);
  });

  it('login without TOTP is totp_required; with TOTP returns wrapped DEK', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'login@example.com');

    // Advance past the confirm step's 30s counter so a fresh TOTP token is generated
    t.clock.advance(30_000);

    const client = t.withJar();

    // Step 1: password only -> 401 totp_required (does NOT count as a failure)
    const step1 = await client.post('/api/auth/login', {
      email: '  LOGIN@Example.com ',
      authKey: body.authKey,
    });
    expect(step1.status).toBe(401);
    expect(ApiErrorSchema.parse(await step1.json())).toEqual({ error: 'totp_required' });

    // Step 2: password + valid TOTP -> 200 full + wrappedDekPassword + new_device mail + audit
    const token = totpToken(totpSecret, t.clock.now());
    const step2 = await client.post(
      '/api/auth/login',
      {
        email: body.email,
        authKey: body.authKey,
        totp: token,
      },
      { 'user-agent': 'Firefox/135 TestDevice' },
    );
    expect(step2.status).toBe(200);
    expect(step2.headers.get('set-cookie')).not.toContain('Max-Age');
    const loginData = LoginResponse.parse(await step2.json());
    expect(loginData).toEqual({
      userId: body.userId,
      stage: 'full',
      wrappedDekPassword: body.wrappedDekPassword,
    });

    // Full session cookie works
    expect((await client.get('/api/__test/full')).status).toBe(200);

    // new_device email sent
    const newDeviceMail = t.mailer.sent.find((m) => m.tag === 'new_device');
    expect(newDeviceMail).toBeDefined();
    expect(newDeviceMail?.to).toBe('login@example.com');
    expect(newDeviceMail?.text).toContain('Firefox/135 TestDevice');

    // Audit 'login' recorded
    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events.some((e) => e.type === 'login')).toBe(true);
    expect(
      (
        await t.db.select({ count: users.loginCount }).from(users).where(eq(users.id, body.userId))
      )[0]?.count,
    ).toBe(1);
  });

  it('same TOTP token cannot be reused (afterCounter)', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'replay@example.com');

    // The token used during confirm already set totp_last_counter to current counter
    const confirmStepToken = totpToken(totpSecret, t.clock.now());
    const immediateReplay = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: confirmStepToken,
    });
    expect(immediateReplay.status).toBe(401);
    expect(ApiErrorSchema.parse(await immediateReplay.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Advance 30s -> new token works once
    t.clock.advance(30_000);
    const nextToken = totpToken(totpSecret, t.clock.now());
    const firstOk = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: nextToken,
    });
    expect(firstOk.status).toBe(200);

    // Reusing the exact same token immediately -> rejected
    const secondReplay = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: nextToken,
    });
    expect(secondReplay.status).toBe(401);
    expect(ApiErrorSchema.parse(await secondReplay.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Even advancing 30s and trying the previous counter's token (within window: 1) -> rejected
    t.clock.advance(30_000);
    const prevWindowReplay = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: nextToken,
    });
    expect(prevWindowReplay.status).toBe(401);
    expect(ApiErrorSchema.parse(await prevWindowReplay.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Audit 'login_esuat' recorded for failed replay attempts
    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events.filter((e) => e.type === 'login_esuat').length).toBeGreaterThanOrEqual(3);
  });

  it('backup code works once', async () => {
    const t = await makeApp();
    const { body, backupCodes } = await onboardFull(t, 'backup@example.com');

    const code = backupCodes[0];
    expect(code).toBeDefined();
    if (!code) {
      throw new Error('Codul de rezervă lipsește');
    }

    // Exercise normalization: lowercase, extra spaces, hyphens, I/L -> 1, O -> 0
    const normalizedInput = `  ${code
      .toLowerCase()
      .replaceAll('1', 'l')
      .replaceAll('0', 'o')
      .replace('-', ' - ')}  `;

    const first = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      backupCode: normalizedInput,
    });
    expect(first.status).toBe(200);
    const firstData = LoginResponse.parse(await first.json());
    expect(firstData.stage).toBe('full');
    expect(firstData.wrappedDekPassword).toEqual(body.wrappedDekPassword);

    // Second use of same backup code -> 401 invalid_credentials
    const second = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      backupCode: code,
    });
    expect(second.status).toBe(401);
    expect(ApiErrorSchema.parse(await second.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Another unused backup code still works
    const secondCode = backupCodes[1];
    expect(secondCode).toBeDefined();
    const another = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      backupCode: secondCode,
    });
    expect(another.status).toBe(200);
  });

  it('5 failed logins for an email → 429 with retryAfterSec', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'ratelimit@example.com');
    const wrongAuthKey = b64u.encode(randomBytes(32));

    // Verify totp_required does NOT consume email failure budget
    const reqTotp = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
    });
    expect(reqTotp.status).toBe(401);
    expect(ApiErrorSchema.parse(await reqTotp.json())).toEqual({ error: 'totp_required' });

    // 5 failed logins (different IPs so per-IP limit doesn't mask per-email limit)
    for (let i = 0; i < 5; i++) {
      const res = await t.withJar().post(
        '/api/auth/login',
        {
          email: body.email,
          authKey: wrongAuthKey,
        },
        { 'x-forwarded-for': `198.51.100.${i + 10}` },
      );
      expect(res.status).toBe(401);
      expect(ApiErrorSchema.parse(await res.json())).toEqual({
        error: 'invalid_credentials',
      });
    }

    // 6th attempt — even with valid credentials — immediately returns 429 rate_limited
    t.clock.advance(30_000);
    const blocked = await t.withJar().post(
      '/api/auth/login',
      {
        email: body.email,
        authKey: body.authKey,
        totp: totpToken(totpSecret, t.clock.now()),
      },
      { 'x-forwarded-for': '198.51.100.99' },
    );
    expect(blocked.status).toBe(429);
    const errBody = ApiErrorSchema.parse(await blocked.json());
    expect(errBody.error).toBe('rate_limited');
    expect(errBody.retryAfterSec).toBeGreaterThan(0);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);

    // After 15 minutes window expires, valid login succeeds
    t.clock.advance(15 * 60_000);
    const afterWindow = await t.withJar().post(
      '/api/auth/login',
      {
        email: body.email,
        authKey: body.authKey,
        totp: totpToken(totpSecret, t.clock.now()),
      },
      { 'x-forwarded-for': '198.51.100.100' },
    );
    expect(afterWindow.status).toBe(200);
  });

  it('account without 2FA configured logs into onboarding stage only', async () => {
    const t = await makeApp();
    const { body } = await registerAndVerify(t, 'no2fa@example.com');
    const mailCountBefore = t.mailer.sent.length;

    const client = t.withJar();
    const res = await client.post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
    });
    expect(res.status).toBe(200);
    const data = LoginResponse.parse(await res.json());
    expect(data).toEqual({
      userId: body.userId,
      stage: 'onboarding',
    });
    expect(data.wrappedDekPassword).toBeUndefined();

    // Onboarding session cannot access full-only routes
    const fullCheck = await client.get('/api/__test/full');
    expect(fullCheck.status).toBe(403);
    expect(ApiErrorSchema.parse(await fullCheck.json())).toEqual({
      error: 'onboarding_required',
    });

    // No new_device email sent on onboarding login
    expect(t.mailer.sent.length).toBe(mailCountBefore);
  });

  it('unlock with valid full session returns wrapped DEK without TOTP', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'unlock@example.com');

    // Valid authKey returns wrappedDekPassword without TOTP
    const okRes = await t.post('/api/auth/unlock', { authKey: body.authKey });
    expect(okRes.status).toBe(200);
    const unlocked = UnlockResponse.parse(await okRes.json());
    expect(unlocked).toEqual({
      userId: body.userId,
      wrappedDekPassword: body.wrappedDekPassword,
    });

    // Wrong authKey -> 401 invalid_credentials
    const wrongRes = await t.post('/api/auth/unlock', {
      authKey: b64u.encode(randomBytes(32)),
    });
    expect(wrongRes.status).toBe(401);
    expect(ApiErrorSchema.parse(await wrongRes.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Onboarding session cannot call unlock -> 403 onboarding_required
    const onboardClient = t.withJar();
    const { body: onboardBody } = await registerAndVerify(onboardClient, 'unlock-onb@example.com');
    const forbidden = await onboardClient.post('/api/auth/unlock', {
      authKey: onboardBody.authKey,
    });
    expect(forbidden.status).toBe(403);
    expect(ApiErrorSchema.parse(await forbidden.json())).toEqual({
      error: 'onboarding_required',
    });

    // Rate limit 10 / 15 min per session (we already made 2 calls on `t`, so 8 more pass, 11th -> 429)
    for (let i = 0; i < 8; i++) {
      const r = await t.post('/api/auth/unlock', { authKey: body.authKey });
      expect(r.status).toBe(200);
    }
    const eleventh = await t.post('/api/auth/unlock', { authKey: body.authKey });
    expect(eleventh.status).toBe(429);
    const rlErr = ApiErrorSchema.parse(await eleventh.json());
    expect(rlErr.error).toBe('rate_limited');
    expect(rlErr.retryAfterSec).toBeGreaterThan(0);
  });

  it('totp secret is stored encrypted (not base32 plaintext) in DB', async () => {
    const t = await makeApp();
    const { body, totpSecret, backupCodes } = await onboardFull(t, 'encrypted@example.com');

    const rows = await t.db
      .select({
        totpSecretEnc: users.totpSecretEnc,
        totpPendingEnc: users.totpPendingEnc,
        totpEnabledAt: users.totpEnabledAt,
        totpLastCounter: users.totpLastCounter,
      })
      .from(users)
      .where(eq(users.id, body.userId));

    const user = rows[0];
    expect(user).toBeDefined();
    expect(user?.totpSecretEnc).not.toBeNull();
    expect(user?.totpPendingEnc).toBeNull();
    expect(user?.totpEnabledAt).not.toBeNull();
    expect(user?.totpLastCounter).toBe(Math.floor(t.clock.now().getTime() / 1000 / 30));

    const encBuf = user?.totpSecretEnc ?? Buffer.alloc(0);
    // Ciphertext must not contain plaintext base32 secret
    expect(encBuf.toString('utf8')).not.toContain(totpSecret);
    expect(encBuf.includes(Buffer.from(totpSecret, 'utf8'))).toBe(false);

    // Decrypting with APP_ENCRYPTION_KEY yields the exact base32 secret
    const decrypted = openServer(t.config.appEncryptionKey, encBuf, totpAad(body.userId)).toString(
      'utf8',
    );
    expect(decrypted).toBe(totpSecret);

    // Backup codes are stored as HMAC-SHA256(SERVER_HMAC_SECRET, 'backup|' + userId + '|' + normalized)
    const storedCodes = await t.db
      .select({ codeHash: totpBackupCodes.codeHash, usedAt: totpBackupCodes.usedAt })
      .from(totpBackupCodes)
      .where(eq(totpBackupCodes.userId, body.userId));
    expect(storedCodes).toHaveLength(10);

    const firstCode = backupCodes[0] ?? '';
    const expectedHash = hmac(
      t.config.serverHmacSecret,
      `backup|${body.userId}|${firstCode.replace('-', '')}`,
    );
    expect(storedCodes.some((row) => Buffer.compare(row.codeHash, expectedHash) === 0)).toBe(true);
    for (const row of storedCodes) {
      expect(row.usedAt).toBeNull();
      expect(row.codeHash.toString('utf8')).not.toContain(firstCode.replace('-', ''));
    }
  });

  it('a TOTP secret copied to another user no longer opens (AAD binds userId)', async () => {
    const t = await makeApp();
    const a = await onboardFull(t, 'aad-a@example.com');
    const b = await onboardFull(t.withJar(), 'aad-b@example.com');
    const rowA = await t.db
      .select({ enc: users.totpSecretEnc })
      .from(users)
      .where(eq(users.id, a.body.userId));
    await t.db
      .update(users)
      .set({ totpSecretEnc: rowA[0]?.enc ?? null, totpLastCounter: null })
      .where(eq(users.id, b.body.userId));

    t.clock.advance(30_000);
    const res = await t.withJar().post('/api/auth/login', {
      email: b.body.email,
      authKey: b.body.authKey,
      totp: totpToken(a.totpSecret, t.clock.now()),
    });
    expect(res.status).toBe(401);
  });

  it('a TOTP secret sealed without the user-bound AAD never verifies (no legacy fallback)', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'legacy-aad@example.com');
    const legacy = sealServer(t.config.appEncryptionKey, new TextEncoder().encode(totpSecret));
    await t.db.update(users).set({ totpSecretEnc: legacy }).where(eq(users.id, body.userId));

    t.clock.advance(30_000);
    const res = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(res.status).toBe(401);
    const after = await t.db
      .select({ enc: users.totpSecretEnc })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(after[0]?.enc?.equals(legacy)).toBe(true);
  });

  it('reconfiguring 2FA in full session requires current 2FA and replaces secret + backup codes', async () => {
    const t = await makeApp();
    const {
      body,
      totpSecret: oldSecret,
      backupCodes: oldCodes,
    } = await onboardFull(t, 'reconfig@example.com');

    // Missing current 2FA -> 401 totp_required
    const missing = await t.post('/api/auth/2fa/setup', {});
    expect(missing.status).toBe(401);
    expect(ApiErrorSchema.parse(await missing.json())).toEqual({ error: 'totp_required' });

    // Invalid current TOTP -> 401 invalid_credentials
    const invalid = await t.post('/api/auth/2fa/setup', { totp: '000000' });
    expect(invalid.status).toBe(401);
    expect(ApiErrorSchema.parse(await invalid.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Advance 30s and provide valid current TOTP -> returns new pending secret
    t.clock.advance(30_000);
    const setupRes = await t.post('/api/auth/2fa/setup', {
      totp: totpToken(oldSecret, t.clock.now()),
    });
    expect(setupRes.status).toBe(200);
    const newSetup = TotpSetupResponse.parse(await setupRes.json());
    expect(newSetup.secret).not.toBe(oldSecret);

    // Confirm with new secret's TOTP -> replaces secret and backup codes
    const confirmRes = await t.post('/api/auth/2fa/confirm', {
      totp: totpToken(newSetup.secret, t.clock.now()),
    });
    expect(confirmRes.status).toBe(200);
    const newConfirmed = TotpConfirmResponse.parse(await confirmRes.json());
    expect(newConfirmed.backupCodes).toHaveLength(10);

    // Old backup codes no longer work
    const oldBackupRes = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      backupCode: oldCodes[0],
    });
    expect(oldBackupRes.status).toBe(401);

    // Old TOTP secret no longer works, new TOTP secret works after 30s
    t.clock.advance(30_000);
    const oldTotpLogin = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(oldSecret, t.clock.now()),
    });
    expect(oldTotpLogin.status).toBe(401);

    const newTotpLogin = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(newSetup.secret, t.clock.now()),
    });
    expect(newTotpLogin.status).toBe(200);
  });

  it('regenerating backup codes requires valid TOTP, invalidates old codes, and logs audit', async () => {
    const t = await makeApp();
    const { body, totpSecret, backupCodes: oldCodes } = await onboardFull(t, 'regen@example.com');

    // Invalid TOTP -> 401 invalid_credentials
    const bad = await t.post('/api/auth/2fa/backup-codes/regenerate', { totp: '000000' });
    expect(bad.status).toBe(401);
    expect(ApiErrorSchema.parse(await bad.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Valid TOTP (after 30s) -> 10 new backup codes
    t.clock.advance(30_000);
    const ok = await t.post('/api/auth/2fa/backup-codes/regenerate', {
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(ok.status).toBe(200);
    const regenerated = TotpConfirmResponse.parse(await ok.json());
    expect(regenerated.backupCodes).toHaveLength(10);
    for (const bc of regenerated.backupCodes) {
      expect(bc).toMatch(BACKUP_CODE_RE);
    }

    // Old backup code is invalidated
    const oldUse = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      backupCode: oldCodes[0],
    });
    expect(oldUse.status).toBe(401);

    // New backup code works
    const newUse = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      backupCode: regenerated.backupCodes[0],
    });
    expect(newUse.status).toBe(200);

    // Audit event recorded
    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events.some((e) => e.type === 'coduri_rezerva_regenerate')).toBe(true);
  });

  it('normalizeBackupCode strips whitespace/hyphens, uppercases, and maps I/L->1 and O->0', () => {
    expect(normalizeBackupCode(' a1i l0o - bcdef ')).toBe('A11100BCDEF');
    expect(normalizeBackupCode('iIlLoO-1234')).toBe('1111001234');
  });

  it('reconfiguring 2FA in full session also accepts a valid backupCode', async () => {
    const t = await makeApp();
    const { backupCodes } = await onboardFull(t, 'reconfig-backup@example.com');
    const code = backupCodes[0];
    expect(code).toBeDefined();

    const setupRes = await t.post('/api/auth/2fa/setup', { backupCode: code });
    expect(setupRes.status).toBe(200);
    const setup = TotpSetupResponse.parse(await setupRes.json());
    expect(setup.secret.length).toBeGreaterThanOrEqual(32);

    // Same backup code cannot be reused for another setup call
    const reuseRes = await t.post('/api/auth/2fa/setup', { backupCode: code });
    expect(reuseRes.status).toBe(401);
    expect(ApiErrorSchema.parse(await reuseRes.json())).toEqual({
      error: 'invalid_credentials',
    });
  });

  it('login enforces 10 / 15 min per-IP rate limit', async () => {
    const t = await makeApp();
    const authKey = b64u.encode(randomBytes(32));

    for (let i = 0; i < 10; i++) {
      const res = await t
        .withJar()
        .post(
          '/api/auth/login',
          { email: `ip-rl-${i}@example.com`, authKey },
          { 'x-forwarded-for': '203.0.113.77' },
        );
      expect(res.status).toBe(401);
    }

    const eleventh = await t
      .withJar()
      .post(
        '/api/auth/login',
        { email: 'ip-rl-10@example.com', authKey },
        { 'x-forwarded-for': '203.0.113.77' },
      );
    expect(eleventh.status).toBe(429);
    const errBody = ApiErrorSchema.parse(await eleventh.json());
    expect(errBody.error).toBe('rate_limited');
    expect(errBody.retryAfterSec).toBeGreaterThan(0);
  });

  it('login on non-existent or disabled account returns 401 invalid_credentials', async () => {
    const t = await makeApp();

    // Non-existent account -> 401 invalid_credentials (timing equalized)
    const unknown = await t.post('/api/auth/login', {
      email: 'nu-exista@example.com',
      authKey: b64u.encode(randomBytes(32)),
    });
    expect(unknown.status).toBe(401);
    expect(ApiErrorSchema.parse(await unknown.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Disabled account -> 401 invalid_credentials even with valid password + TOTP
    const { body, totpSecret } = await onboardFull(t, 'disabled-login@example.com');
    await t.db.update(users).set({ disabledAt: t.clock.now() }).where(eq(users.id, body.userId));

    t.clock.advance(30_000);
    const disabledRes = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(disabledRes.status).toBe(401);
    expect(ApiErrorSchema.parse(await disabledRes.json())).toEqual({
      error: 'invalid_credentials',
    });
  });

  it('logs never contain authKey, TOTP secret, TOTP codes, backup codes, envelopes, or session cookies', async () => {
    const t = await makeApp();
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    const { body, totpSecret, backupCodes } = await onboardFull(t, 'noleak2fa@example.com');
    t.clock.advance(30_000);
    const loginTotp = totpToken(totpSecret, t.clock.now());
    const loginRes = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: loginTotp,
    });
    expect(loginRes.status).toBe(200);

    const sessionToken = loginRes.headers
      .getSetCookie()
      .find((c) => c.startsWith('__Host-terafolio_session='))
      ?.split(';')[0]
      ?.slice('__Host-terafolio_session='.length);
    expect(sessionToken).toBeTruthy();

    expect((await t.post('/api/auth/unlock', { authKey: body.authKey })).status).toBe(200);

    const allLogs = lines.join('');
    expect(allLogs).not.toContain(body.authKey);
    expect(allLogs).not.toContain(totpSecret);
    expect(allLogs).not.toContain(loginTotp);
    expect(allLogs).not.toContain(body.wrappedDekPassword.ct);
    for (const bc of backupCodes) {
      expect(allLogs).not.toContain(bc);
    }
    if (sessionToken) {
      expect(allLogs).not.toContain(sessionToken);
    }
  });

  it('stale onboarding session cannot hijack 2FA or self-upgrade after another session enables 2FA', async () => {
    const t = await makeApp();
    const { body } = await registerAndVerify(t, 'stale-onb@example.com');

    // Session B logs in before 2FA is enabled -> gets a second 'onboarding' session
    const sessionB = t.withJar();
    const loginB = await sessionB.post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
    });
    expect(loginB.status).toBe(200);
    expect(LoginResponse.parse(await loginB.json()).stage).toBe('onboarding');

    // Session A sets up and confirms 2FA -> upgrades Session A and revokes other onboarding sessions
    const setupA = TotpSetupResponse.parse(await (await t.post('/api/auth/2fa/setup')).json());
    const confirmA = await t.post('/api/auth/2fa/confirm', {
      totp: totpToken(setupA.secret, t.clock.now()),
    });
    expect(confirmA.status).toBe(200);

    // Session B is now revoked (401 unauthorized) and cannot call setup or confirm
    const setupB = await sessionB.post('/api/auth/2fa/setup');
    expect(setupB.status).toBe(401);
    expect(ApiErrorSchema.parse(await setupB.json())).toEqual({ error: 'unauthorized' });

    const confirmB = await sessionB.post('/api/auth/2fa/confirm', { totp: '123456' });
    expect(confirmB.status).toBe(401);
    expect(ApiErrorSchema.parse(await confirmB.json())).toEqual({ error: 'unauthorized' });

    // Defense-in-depth: even if an unrevoked onboarding session exists after 2FA is enabled,
    // both /2fa/setup and /2fa/confirm reject it with 403 forbidden without overwriting the secret
    const staleToken = await createSession(
      t.db,
      body.userId,
      'onboarding',
      { ip: '198.51.100.5', ua: 'StaleOnboardingClient' },
      t.clock.now(),
    );
    const staleCookie = `__Host-terafolio_session=${staleToken}`;

    const staleSetup = await t.withJar().post('/api/auth/2fa/setup', undefined, {
      Cookie: staleCookie,
    });
    expect(staleSetup.status).toBe(403);
    expect(ApiErrorSchema.parse(await staleSetup.json())).toEqual({ error: 'forbidden' });

    // Full Session A starts a legitimate reconfig (sets totp_pending_enc)
    t.clock.advance(30_000);
    const reconfigSetup = TotpSetupResponse.parse(
      await (
        await t.post('/api/auth/2fa/setup', { totp: totpToken(setupA.secret, t.clock.now()) })
      ).json(),
    );

    // Stale onboarding session cannot confirm the pending secret or self-upgrade
    const staleConfirm = await t
      .withJar()
      .post(
        '/api/auth/2fa/confirm',
        { totp: totpToken(reconfigSetup.secret, t.clock.now()) },
        { Cookie: staleCookie },
      );
    expect(staleConfirm.status).toBe(403);
    expect(ApiErrorSchema.parse(await staleConfirm.json())).toEqual({ error: 'forbidden' });

    // Stale onboarding session is still NOT full and original secret is still intact
    expect((await t.withJar().get('/api/__test/full', { Cookie: staleCookie })).status).toBe(403);

    const stored = await t.db
      .select({ totpSecretEnc: users.totpSecretEnc })
      .from(users)
      .where(eq(users.id, body.userId));
    const currentSecret = openServer(
      t.config.appEncryptionKey,
      stored[0]?.totpSecretEnc ?? Buffer.alloc(0),
      totpAad(body.userId),
    ).toString('utf8');
    expect(currentSecret).toBe(setupA.secret);
  });
});
