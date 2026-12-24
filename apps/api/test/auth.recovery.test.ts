import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  ApiErrorSchema,
  b64u,
  type Envelope,
  KDF_DEFAULT,
  LoginResponse,
  MeResponse,
  RecoveryStartResponse,
} from '@terafolio/shared';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { withUser } from '../src/db/client.js';
import { verifyDekProof } from '../src/auth/recovery-code.js';
import { auditEvents, emailCodes, sessions, users } from '../src/db/schema.js';
import {
  fakeAccount,
  lastCode,
  onboardFull,
  registerAndVerify,
  totpToken,
} from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function fakeEnvelope(): Envelope {
  return {
    v: 1,
    iv: b64u.encode(randomBytes(12)),
    ct: b64u.encode(randomBytes(48)),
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

async function setupRecovery(
  t: TestApp,
  dekProof: string,
): Promise<{
  recoverySalt: string;
  wrappedDekRecovery: Envelope;
  recoveryCode: string;
}> {
  const recoverySalt = b64u.encode(randomBytes(16));
  const wrappedDekRecovery = fakeEnvelope();
  const recoveryCode = fakeRecoveryCode();

  const res = await t.post('/api/recovery-code/rotate', {
    dekProof,
    recoverySalt,
    wrappedDekRecovery,
    recoveryCode,
  });
  expect(res.status).toBe(204);

  return { recoverySalt, wrappedDekRecovery, recoveryCode };
}

describe('Auth: cod de recuperare, schimbare parolă, recuperare prin email, resetare de pe dispozitiv', () => {
  const cleanups: TestApp[] = [];

  async function makeApp(
    overrides?: Parameters<typeof createTestApp>[0],
  ): Promise<TestApp> {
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

  it('recovery happy path rotates R, revokes all sessions, new password logs in', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'recover-happy@example.com');
    const initialRecovery = await setupRecovery(t, body.dekProof);

    // Log in on a second device so we can confirm ALL sessions are revoked on recovery
    t.clock.advance(30_000);
    const secondDevice = t.withJar();
    const secondLogin = await secondDevice.post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(secondLogin.status).toBe(200);

    // Public client initiates recovery
    const publicClient = t.withJar();
    const reqRes = await publicClient.post('/api/auth/recovery/request', {
      email: '  RECOVER-HAPPY@Example.com ',
    });
    expect(reqRes.status).toBe(204);
    const emailCode = lastCode(t.mailer, 'recovery_code');

    // Step 2: recovery/start with valid code + TOTP
    t.clock.advance(30_000);
    const startRes = await publicClient.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(startRes.status).toBe(200);
    const startData = RecoveryStartResponse.parse(await startRes.json());
    expect(startData).toEqual({
      userId: body.userId,
      recoverySalt: initialRecovery.recoverySalt,
      wrappedDekRecovery: initialRecovery.wrappedDekRecovery,
    });

    // Step 3: recovery/complete rotates password and R'
    const newAuthKey = b64u.encode(randomBytes(32));
    const newKdfSalt = b64u.encode(randomBytes(16));
    const newWrappedDekPassword = fakeEnvelope();
    const newRecoverySalt = b64u.encode(randomBytes(16));
    const newWrappedDekRecovery = fakeEnvelope();
    const newRecoveryCode = fakeRecoveryCode();
    const requestId = randomUUID();

    const completeRes = await publicClient.post('/api/auth/recovery/complete', {
      email: body.email,
      code: emailCode,
      requestId,
      dekProof: body.dekProof,
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword,
      newRecoverySalt,
      newWrappedDekRecovery,
      newRecoveryCode,
    });
    expect(completeRes.status).toBe(200);
    expect(await completeRes.json()).toEqual({
      userId: body.userId,
      stage: 'full',
    });

    // New session from recovery/complete is a valid 'full' session
    expect((await publicClient.get('/api/__test/full')).status).toBe(200);

    // Both previous sessions (t and secondDevice) are revoked
    expect((await t.get('/api/auth/me')).status).toBe(401);
    expect((await secondDevice.get('/api/auth/me')).status).toBe(401);

    // DB updated with rotated R' and new password material
    const userRows = await t.db
      .select({
        recoverySalt: users.recoverySalt,
        wrappedDekRecovery: users.wrappedDekRecovery,
        wrappedDekPassword: users.wrappedDekPassword,
        kdfSalt: users.kdfSalt,
      })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(b64u.encode(userRows[0]?.recoverySalt ?? Buffer.alloc(0))).toBe(newRecoverySalt);
    expect(userRows[0]?.wrappedDekRecovery).toEqual(newWrappedDekRecovery);
    expect(userRows[0]?.wrappedDekPassword).toEqual(newWrappedDekPassword);
    expect(b64u.encode(userRows[0]?.kdfSalt ?? Buffer.alloc(0))).toBe(newKdfSalt);

    // Emails sent: new recovery_kit with R' and password_changed
    const kits = t.mailer.sent.filter((m) => m.tag === 'recovery_kit');
    expect(kits).toHaveLength(2); // 1 initial rotate + 1 recovery rotation
    expect(kits[1]?.text).toContain(newRecoveryCode);
    expect(t.mailer.sent.some((m) => m.tag === 'password_changed')).toBe(true);

    // Audit recorded 'recuperare'
    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events.some((e) => e.type === 'recuperare')).toBe(true);

    // Old password no longer logs in; new password logs in and returns newWrappedDekPassword
    t.clock.advance(30_000);
    const oldPwdLogin = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(oldPwdLogin.status).toBe(401);

    const newPwdLogin = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: newAuthKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(newPwdLogin.status).toBe(200);
    const loginData = LoginResponse.parse(await newPwdLogin.json());
    expect(loginData).toEqual({
      userId: body.userId,
      stage: 'full',
      wrappedDekPassword: newWrappedDekPassword,
    });
  });

  it('recovery/complete with wrong dekProof is 403 and changes nothing', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'wrong-dek@example.com');
    await setupRecovery(t, body.dekProof);

    const client = t.withJar();
    expect((await client.post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    t.clock.advance(30_000);
    const startRes = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(startRes.status).toBe(200);

    const [before] = await t.db
      .select({
        authHash: users.authHash,
        wrappedDekPassword: users.wrappedDekPassword,
        wrappedDekRecovery: users.wrappedDekRecovery,
        recoverySalt: users.recoverySalt,
      })
      .from(users)
      .where(eq(users.id, body.userId));

    const mailsBefore = t.mailer.sent.length;
    const wrongDekProof = b64u.encode(randomBytes(32));
    const completePayload = {
      email: body.email,
      code: emailCode,
      requestId: randomUUID(),
      dekProof: wrongDekProof,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      newRecoverySalt: b64u.encode(randomBytes(16)),
      newWrappedDekRecovery: fakeEnvelope(),
      newRecoveryCode: fakeRecoveryCode(),
    };

    const badRes = await client.post('/api/auth/recovery/complete', completePayload);
    expect(badRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await badRes.json())).toEqual({ error: 'dek_proof_invalid' });

    // Nothing changed in DB, no extra emails sent
    const [after] = await t.db
      .select({
        authHash: users.authHash,
        wrappedDekPassword: users.wrappedDekPassword,
        wrappedDekRecovery: users.wrappedDekRecovery,
        recoverySalt: users.recoverySalt,
      })
      .from(users)
      .where(eq(users.id, body.userId));

    expect(after).toEqual(before);
    expect(t.mailer.sent.length).toBe(mailsBefore);

    // Code was NOT consumed: retrying with the SAME code and the RIGHT dekProof succeeds
    const goodRes = await client.post('/api/auth/recovery/complete', {
      ...completePayload,
      dekProof: body.dekProof,
    });
    expect(goodRes.status).toBe(200);
    expect(await goodRes.json()).toEqual({ userId: body.userId, stage: 'full' });
  });

  it('recovery/complete replay with same requestId returns 200 without second rotation', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'replay-req@example.com');
    await setupRecovery(t, body.dekProof);

    const client = t.withJar();
    expect((await client.post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    t.clock.advance(30_000);
    expect(
      (
        await client.post('/api/auth/recovery/start', {
          email: body.email,
          code: emailCode,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    const completeBody = {
      email: body.email,
      code: emailCode,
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

    const firstRes = await client.post('/api/auth/recovery/complete', completeBody);
    expect(firstRes.status).toBe(200);
    expect(await firstRes.json()).toEqual({ userId: body.userId, stage: 'full' });

    const [snapshotAfterFirst] = await t.db
      .select({
        authHash: users.authHash,
        recoverySalt: users.recoverySalt,
        wrappedDekRecovery: users.wrappedDekRecovery,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, body.userId));

    const kitsAfterFirst = t.mailer.sent.filter((m) => m.tag === 'recovery_kit').length;
    const pwdMailsAfterFirst = t.mailer.sent.filter((m) => m.tag === 'password_changed').length;
    expect(kitsAfterFirst).toBe(2); // 1 initial rotate + 1 recovery rotation
    expect(pwdMailsAfterFirst).toBe(1);

    // Advance clock and replay identical body (simulating network drop retry from a fresh jar)
    t.clock.advance(5_000);
    const retryClient = t.withJar();
    const secondRes = await retryClient.post('/api/auth/recovery/complete', completeBody);
    expect(secondRes.status).toBe(200);
    expect(await secondRes.json()).toEqual({ userId: body.userId, stage: 'full' });

    // No second rotation, no duplicate emails
    const [snapshotAfterSecond] = await t.db
      .select({
        authHash: users.authHash,
        recoverySalt: users.recoverySalt,
        wrappedDekRecovery: users.wrappedDekRecovery,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(snapshotAfterSecond).toEqual(snapshotAfterFirst);
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_kit')).toHaveLength(kitsAfterFirst);
    expect(t.mailer.sent.filter((m) => m.tag === 'password_changed')).toHaveLength(
      pwdMailsAfterFirst,
    );

    // Both original and retried client have working full sessions
    expect((await client.get('/api/__test/full')).status).toBe(200);
    expect((await retryClient.get('/api/__test/full')).status).toBe(200);
  });

  it('recovery/start requires TOTP when 2FA enabled', async () => {
    const t = await makeApp();
    const { body, backupCodes } = await onboardFull(t, 'totp-start@example.com');
    const initialRecovery = await setupRecovery(t, body.dekProof);

    const client = t.withJar();
    expect((await client.post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    // Missing TOTP / backupCode -> 401 totp_required
    const withoutTotp = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
    });
    expect(withoutTotp.status).toBe(401);
    expect(ApiErrorSchema.parse(await withoutTotp.json())).toEqual({ error: 'totp_required' });

    // Invalid TOTP -> 401 invalid_credentials
    const wrongTotp = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
      totp: '000000',
    });
    expect(wrongTotp.status).toBe(401);
    expect(ApiErrorSchema.parse(await wrongTotp.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Valid backupCode passes 2FA -> 200
    const withBackup = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
      backupCode: backupCodes[0],
    });
    expect(withBackup.status).toBe(200);
    expect(RecoveryStartResponse.parse(await withBackup.json())).toEqual({
      userId: body.userId,
      recoverySalt: initialRecovery.recoverySalt,
      wrappedDekRecovery: initialRecovery.wrappedDekRecovery,
    });
  });

  it('recovery/complete cannot bypass 2FA if recovery/start was not completed', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'no-bypass@example.com');
    await setupRecovery(t, body.dekProof);

    const client = t.withJar();
    expect((await client.post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    const completeBody = {
      email: body.email,
      code: emailCode,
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

    // Direct call to recovery/complete without calling recovery/start -> 401 totp_required
    const directAttempt = await client.post('/api/auth/recovery/complete', completeBody);
    expect(directAttempt.status).toBe(401);
    expect(ApiErrorSchema.parse(await directAttempt.json())).toEqual({ error: 'totp_required' });

    // Calling recovery/start WITHOUT TOTP fails 401 totp_required and MUST NOT set verified_at
    const startNoTotp = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
    });
    expect(startNoTotp.status).toBe(401);

    const afterStartNoTotp = await client.post('/api/auth/recovery/complete', completeBody);
    expect(afterStartNoTotp.status).toBe(401);
    expect(ApiErrorSchema.parse(await afterStartNoTotp.json())).toEqual({
      error: 'totp_required',
    });

    // Calling recovery/start with WRONG TOTP fails 401 invalid_credentials and MUST NOT set verified_at
    const startWrongTotp = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
      totp: '000000',
    });
    expect(startWrongTotp.status).toBe(401);

    const afterStartWrongTotp = await client.post('/api/auth/recovery/complete', completeBody);
    expect(afterStartWrongTotp.status).toBe(401);
    expect(ApiErrorSchema.parse(await afterStartWrongTotp.json())).toEqual({
      error: 'totp_required',
    });

    // Once recovery/start succeeds with valid TOTP, recovery/complete succeeds
    t.clock.advance(30_000);
    const startOk = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(startOk.status).toBe(200);

    const completeOk = await client.post('/api/auth/recovery/complete', completeBody);
    expect(completeOk.status).toBe(200);
    expect(await completeOk.json()).toEqual({ userId: body.userId, stage: 'full' });
  });

  it('recovery/request never reveals account existence', async () => {
    const t = await makeApp();

    // Unknown email -> 204, no mail
    const unknownRes = await t.post('/api/auth/recovery/request', {
      email: 'inexistent@example.com',
    });
    expect(unknownRes.status).toBe(204);
    expect(t.mailer.sent).toHaveLength(0);

    // Disabled account with recovery set -> 204, no recovery_code mail
    const { body } = await onboardFull(t, 'disabled-rec@example.com');
    await setupRecovery(t, body.dekProof);
    await t.db
      .update(users)
      .set({ disabledAt: t.clock.now() })
      .where(eq(users.id, body.userId));

    const disabledRes = await t.withJar().post('/api/auth/recovery/request', {
      email: body.email,
    });
    expect(disabledRes.status).toBe(204);
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_code')).toHaveLength(0);

    // Rate limit 3 / hour per email: 4th request STILL returns 204 but does NOT send a 4th mail
    const activeClient = t.withJar();
    const { body: activeBody } = await onboardFull(activeClient, 'rl-rec@example.com');
    await setupRecovery(activeClient, activeBody.dekProof);

    for (let i = 0; i < 4; i++) {
      const r = await t.withJar().post('/api/auth/recovery/request', {
        email: activeBody.email,
      });
      expect(r.status).toBe(204);
    }
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_code')).toHaveLength(3);
  });

  it('recovery/request ignored when recovery not set yet', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'no-recovery-yet@example.com');

    const res = await t.withJar().post('/api/auth/recovery/request', { email: body.email });
    expect(res.status).toBe(204);
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_code')).toHaveLength(0);

    // Unverified account is also silently ignored
    const unverifiedClient = t.withJar();
    const unverifiedAccount = fakeAccount('unverified-rec@example.com');
    expect((await unverifiedClient.post('/api/auth/register', unverifiedAccount)).status).toBe(201);
    const unvRes = await t.withJar().post('/api/auth/recovery/request', {
      email: unverifiedAccount.email,
    });
    expect(unvRes.status).toBe(204);
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_code')).toHaveLength(0);
  });

  it('rotate requires valid dekProof', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'rotate-dek@example.com');

    // Onboarding session cannot call rotate -> 403 onboarding_required
    const onbClient = t.withJar();
    const { body: onbBody } = await registerAndVerify(onbClient, 'rotate-onb@example.com');
    const onbRes = await onbClient.post('/api/recovery-code/rotate', {
      dekProof: onbBody.dekProof,
      recoverySalt: b64u.encode(randomBytes(16)),
      wrappedDekRecovery: fakeEnvelope(),
      recoveryCode: fakeRecoveryCode(),
    });
    expect(onbRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await onbRes.json())).toEqual({ error: 'onboarding_required' });

    // Wrong dekProof -> 403 dek_proof_invalid, recoverySet stays false, no recovery_kit mail
    const badRes = await t.post('/api/recovery-code/rotate', {
      dekProof: b64u.encode(randomBytes(32)),
      recoverySalt: b64u.encode(randomBytes(16)),
      wrappedDekRecovery: fakeEnvelope(),
      recoveryCode: fakeRecoveryCode(),
    });
    expect(badRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await badRes.json())).toEqual({ error: 'dek_proof_invalid' });
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_kit')).toHaveLength(0);

    const meBefore = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(meBefore.recoverySet).toBe(false);

    // Valid dekProof -> 204, recoverySet becomes true, kit mailed, audit recorded
    const recoveryCode = fakeRecoveryCode();
    const okRes = await t.post('/api/recovery-code/rotate', {
      dekProof: body.dekProof,
      recoverySalt: b64u.encode(randomBytes(16)),
      wrappedDekRecovery: fakeEnvelope(),
      recoveryCode,
    });
    expect(okRes.status).toBe(204);

    const meAfter = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(meAfter.recoverySet).toBe(true);

    const kits = t.mailer.sent.filter((m) => m.tag === 'recovery_kit');
    expect(kits).toHaveLength(1);
    expect(kits[0]?.to).toBe('rotate-dek@example.com');
    expect(kits[0]?.text).toContain(recoveryCode);

    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events.some((e) => e.type === 'cod_recuperare_regenerat')).toBe(true);
  });

  it('a new code that stays on the device is saved without any recovery_kit mail', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'no-kit-mail@example.com');
    const kits = () => t.mailer.sent.filter((m) => m.tag === 'recovery_kit');

    // Registration and Settings share this route.
    const recoverySalt = b64u.encode(randomBytes(16));
    const wrappedDekRecovery = fakeEnvelope();
    expect(
      (
        await t.post('/api/recovery-code/rotate', {
          dekProof: body.dekProof,
          recoverySalt,
          wrappedDekRecovery,
        })
      ).status,
    ).toBe(204);
    expect(kits()).toHaveLength(0);
    expect(MeResponse.parse(await (await t.get('/api/auth/me')).json()).recoverySet).toBe(true);

    // Recovery with the emailed one-time code, then a new recovery code that is not sent either.
    const visitor = t.withJar();
    await visitor.post('/api/auth/recovery/request', { email: body.email });
    const code = lastCode(t.mailer, 'recovery_code');
    await t.db.update(users).set({ totpEnabledAt: null, passwordOnly: true });
    const start = await visitor.post('/api/auth/recovery/start', { email: body.email, code });
    expect(RecoveryStartResponse.parse(await start.json())).toEqual({
      userId: body.userId,
      recoverySalt,
      wrappedDekRecovery,
    });
    const complete = await visitor.post('/api/auth/recovery/complete', {
      email: body.email,
      code,
      requestId: randomUUID(),
      dekProof: body.dekProof,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      newRecoverySalt: b64u.encode(randomBytes(16)),
      newWrappedDekRecovery: fakeEnvelope(),
    });
    expect(complete.status).toBe(200);
    expect(kits()).toHaveLength(0);
    expect(t.mailer.sent.some((m) => m.tag === 'password_changed')).toBe(true);
  });

  it('device reset requires email code and dekProof, not the old password', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'device-reset@example.com');

    // Second device session that must be revoked on completion
    t.clock.advance(30_000);
    const otherDevice = t.withJar();
    expect(
      (
        await otherDevice.post('/api/auth/login', {
          email: body.email,
          authKey: body.authKey,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    // Request device reset code
    const reqRes = await t.post('/api/auth/device-reset/request');
    expect(reqRes.status).toBe(204);
    const resetCode = lastCode(t.mailer, 'device_reset_code');

    const newAuthKey = b64u.encode(randomBytes(32));
    const newKdfSalt = b64u.encode(randomBytes(16));
    const newWrappedDekPassword = fakeEnvelope();

    // Weak kdfParams.m -> 400 invalid_input
    const weakRes = await t.post('/api/auth/device-reset/complete', {
      code: resetCode,
      dekProof: body.dekProof,
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT, m: 1024 },
      newWrappedDekPassword,
    });
    expect(weakRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await weakRes.json())).toEqual({ error: 'invalid_input' });

    // Wrong dekProof -> 403 dek_proof_invalid and code NOT consumed
    const badDekRes = await t.post('/api/auth/device-reset/complete', {
      code: resetCode,
      dekProof: b64u.encode(randomBytes(32)),
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword,
    });
    expect(badDekRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await badDekRes.json())).toEqual({ error: 'dek_proof_invalid' });

    // Wrong email code -> 400 invalid_code
    const wrongCode = resetCode === '00000000' ? '11111111' : '00000000';
    const badCodeRes = await t.post('/api/auth/device-reset/complete', {
      code: wrongCode,
      dekProof: body.dekProof,
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword,
    });
    expect(badCodeRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await badCodeRes.json())).toEqual({ error: 'invalid_code' });

    // Valid code + valid dekProof (no old password required!) -> 204
    const okRes = await t.post('/api/auth/device-reset/complete', {
      code: resetCode,
      dekProof: body.dekProof,
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword,
    });
    expect(okRes.status).toBe(204);

    // Current session stays valid; other device session is revoked
    expect((await t.get('/api/auth/me')).status).toBe(200);
    expect((await otherDevice.get('/api/auth/me')).status).toBe(401);

    // Password changed mail + audit 'resetare_dispozitiv'
    expect(t.mailer.sent.some((m) => m.tag === 'password_changed')).toBe(true);
    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events.some((e) => e.type === 'resetare_dispozitiv')).toBe(true);

    // New password logs in, old password fails
    t.clock.advance(30_000);
    const oldLogin = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: newAuthKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(newLogin.status).toBe(200);
    expect(LoginResponse.parse(await newLogin.json()).wrappedDekPassword).toEqual(
      newWrappedDekPassword,
    );

    // Rate limit 3 / hour on device-reset/request (already made 1 call above -> 2 more pass, 4th -> 429)
    expect((await t.post('/api/auth/device-reset/request')).status).toBe(204);
    expect((await t.post('/api/auth/device-reset/request')).status).toBe(204);
    const fourth = await t.post('/api/auth/device-reset/request');
    expect(fourth.status).toBe(429);
    const rlErr = ApiErrorSchema.parse(await fourth.json());
    expect(rlErr.error).toBe('rate_limited');
    expect(rlErr.retryAfterSec).toBeGreaterThan(0);
  });

  it('password change with wrong current password is 401 invalid_credentials', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'pwd-change@example.com');

    // Second device session
    t.clock.advance(30_000);
    const otherDevice = t.withJar();
    expect(
      (
        await otherDevice.post('/api/auth/login', {
          email: body.email,
          authKey: body.authKey,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    const newAuthKey = b64u.encode(randomBytes(32));
    const newKdfSalt = b64u.encode(randomBytes(16));
    const newWrappedDekPassword = fakeEnvelope();

    // Wrong currentAuthKey -> 401 invalid_credentials
    const wrongPwdRes = await t.post('/api/auth/password/change', {
      currentAuthKey: b64u.encode(randomBytes(32)),
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword,
      dekProof: body.dekProof,
    });
    expect(wrongPwdRes.status).toBe(401);
    expect(ApiErrorSchema.parse(await wrongPwdRes.json())).toEqual({
      error: 'invalid_credentials',
    });

    // Right currentAuthKey + wrong dekProof -> 403 dek_proof_invalid
    const wrongDekRes = await t.post('/api/auth/password/change', {
      currentAuthKey: body.authKey,
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword,
      dekProof: b64u.encode(randomBytes(32)),
    });
    expect(wrongDekRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await wrongDekRes.json())).toEqual({
      error: 'dek_proof_invalid',
    });

    // Weak kdfParams.m -> 400 invalid_input
    const weakRes = await t.post('/api/auth/password/change', {
      currentAuthKey: body.authKey,
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT, m: 4096 },
      newWrappedDekPassword,
      dekProof: body.dekProof,
    });
    expect(weakRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await weakRes.json())).toEqual({ error: 'invalid_input' });

    // Valid password change -> 204, other session revoked, current session stays alive
    const okRes = await t.post('/api/auth/password/change', {
      currentAuthKey: body.authKey,
      newAuthKey,
      newKdfSalt,
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword,
      dekProof: body.dekProof,
    });
    expect(okRes.status).toBe(204);

    expect((await t.get('/api/auth/me')).status).toBe(200);
    expect((await otherDevice.get('/api/auth/me')).status).toBe(401);

    expect(t.mailer.sent.some((m) => m.tag === 'password_changed')).toBe(true);
    const events = await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents));
    expect(events.some((e) => e.type === 'parola_schimbata')).toBe(true);

    // Old password fails, new password works
    t.clock.advance(30_000);
    expect(
      (
        await t.withJar().post('/api/auth/login', {
          email: body.email,
          authKey: body.authKey,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(401);

    const newLogin = await t.withJar().post('/api/auth/login', {
      email: body.email,
      authKey: newAuthKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(newLogin.status).toBe(200);
    expect(LoginResponse.parse(await newLogin.json()).wrappedDekPassword).toEqual(
      newWrappedDekPassword,
    );
  });

  it('recovery code is not persisted anywhere in the DB', async () => {
    const t = await makeApp();
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });

    const { body, totpSecret } = await onboardFull(t, 'no-persist-r@example.com');
    const { recoveryCode } = await setupRecovery(t, body.dekProof);

    // Also run full recovery with a second recovery code R'
    const client = t.withJar();
    expect((await client.post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    t.clock.advance(30_000);
    expect(
      (
        await client.post('/api/auth/recovery/start', {
          email: body.email,
          code: emailCode,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    const newRecoveryCode = fakeRecoveryCode();
    const newAuthKey = b64u.encode(randomBytes(32));
    expect(
      (
        await client.post('/api/auth/recovery/complete', {
          email: body.email,
          code: emailCode,
          requestId: randomUUID(),
          dekProof: body.dekProof,
          newAuthKey,
          newKdfSalt: b64u.encode(randomBytes(16)),
          newKdfParams: { ...KDF_DEFAULT },
          newWrappedDekPassword: fakeEnvelope(),
          newRecoverySalt: b64u.encode(randomBytes(16)),
          newWrappedDekRecovery: fakeEnvelope(),
          newRecoveryCode,
        })
      ).status,
    ).toBe(200);

    // Scan users row serialized as text in Postgres
    const userRowTextRes = await t.db.execute(
      sql`select row_to_json(u)::text as row_text from users u where u.id = ${body.userId}`,
    );
    const userRowText = String((userRowTextRes.rows[0] as { row_text?: unknown })?.row_text ?? '');
    expect(userRowText.length).toBeGreaterThan(0);

    const compactR1 = recoveryCode.replaceAll('-', '');
    const compactR2 = newRecoveryCode.replaceAll('-', '');

    expect(userRowText).not.toContain(recoveryCode);
    expect(userRowText).not.toContain(compactR1);
    expect(userRowText).not.toContain(newRecoveryCode);
    expect(userRowText).not.toContain(compactR2);

    // Also inspect email_codes, sessions, and audit_events
    const allEmailCodes = JSON.stringify(
      await t.db.select().from(emailCodes).where(eq(emailCodes.userId, body.userId)),
    );
    const allSessions = JSON.stringify(
      await t.db.select().from(sessions).where(eq(sessions.userId, body.userId)),
    );
    const allAudits = JSON.stringify(
      await withUser(t.db, body.userId, (tx) => tx.select().from(auditEvents)),
    );
    for (const dump of [allEmailCodes, allSessions, allAudits]) {
      expect(dump).not.toContain(recoveryCode);
      expect(dump).not.toContain(compactR1);
      expect(dump).not.toContain(newRecoveryCode);
      expect(dump).not.toContain(compactR2);
    }

    // Logs must never contain recovery codes, dekProof, or authKey
    const allLogs = lines.join('');
    expect(allLogs).not.toContain(recoveryCode);
    expect(allLogs).not.toContain(compactR1);
    expect(allLogs).not.toContain(newRecoveryCode);
    expect(allLogs).not.toContain(compactR2);
    expect(allLogs).not.toContain(body.dekProof);
    expect(allLogs).not.toContain(newAuthKey);
  });

  it('verifyDekProof helper, weak kdfParams, and expired recovery code are handled safely', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'edge-cases@example.com');
    await setupRecovery(t, body.dekProof);

    // verifyDekProof direct checks
    expect(await verifyDekProof(t.db, body.userId, body.dekProof)).toBe(true);
    expect(await verifyDekProof(t.db, body.userId, b64u.encode(randomBytes(32)))).toBe(false);
    expect(await verifyDekProof(t.db, body.userId, 'not-valid-length')).toBe(false);
    expect(await verifyDekProof(t.db, randomUUID(), body.dekProof)).toBe(false);

    // Request recovery code and verify weak kdfParams.m is rejected with 400 invalid_input
    const client = t.withJar();
    expect((await client.post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    t.clock.advance(30_000);
    expect(
      (
        await client.post('/api/auth/recovery/start', {
          email: body.email,
          code: emailCode,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    const weakComplete = await client.post('/api/auth/recovery/complete', {
      email: body.email,
      code: emailCode,
      requestId: randomUUID(),
      dekProof: body.dekProof,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT, m: 1024 },
      newWrappedDekPassword: fakeEnvelope(),
      newRecoverySalt: b64u.encode(randomBytes(16)),
      newWrappedDekRecovery: fakeEnvelope(),
      newRecoveryCode: fakeRecoveryCode(),
    });
    expect(weakComplete.status).toBe(400);
    expect(ApiErrorSchema.parse(await weakComplete.json())).toEqual({ error: 'invalid_input' });

    // Advance past 15-minute TTL -> uniform invalid_code (anti-enumeration) on both start and complete
    t.clock.advance(15 * 60_000);
    const expiredComplete = await client.post('/api/auth/recovery/complete', {
      email: body.email,
      code: emailCode,
      requestId: randomUUID(),
      dekProof: body.dekProof,
      newAuthKey: b64u.encode(randomBytes(32)),
      newKdfSalt: b64u.encode(randomBytes(16)),
      newKdfParams: { ...KDF_DEFAULT },
      newWrappedDekPassword: fakeEnvelope(),
      newRecoverySalt: b64u.encode(randomBytes(16)),
      newWrappedDekRecovery: fakeEnvelope(),
      newRecoveryCode: fakeRecoveryCode(),
    });
    expect(expiredComplete.status).toBe(400);
    expect(ApiErrorSchema.parse(await expiredComplete.json())).toEqual({ error: 'invalid_code' });

    const expiredStart = await client.post('/api/auth/recovery/start', {
      email: body.email,
      code: emailCode,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(expiredStart.status).toBe(400);
    expect(ApiErrorSchema.parse(await expiredStart.json())).toEqual({ error: 'invalid_code' });
  });

  it('recovery/complete replay is bounded to 5 minutes and rejects wrong dekProof', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'replay-ttl@example.com');
    await setupRecovery(t, body.dekProof);

    const client = t.withJar();
    expect((await client.post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    t.clock.advance(30_000);
    expect(
      (
        await client.post('/api/auth/recovery/start', {
          email: body.email,
          code: emailCode,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    const completeBody = {
      email: body.email,
      code: emailCode,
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

    expect((await client.post('/api/auth/recovery/complete', completeBody)).status).toBe(200);

    // Replay within 5 minutes with WRONG dekProof -> 403 dek_proof_invalid, no session minted
    t.clock.advance(60_000);
    const badProofRetry = t.withJar();
    const badProofRes = await badProofRetry.post('/api/auth/recovery/complete', {
      ...completeBody,
      dekProof: b64u.encode(randomBytes(32)),
    });
    expect(badProofRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await badProofRes.json())).toEqual({ error: 'dek_proof_invalid' });
    expect((await badProofRetry.get('/api/auth/me')).status).toBe(401);

    // Replay after 5 minutes + 1ms from original consumption -> 400 invalid_code, no session minted
    t.clock.advance(4 * 60_000 + 1);
    const expiredRetry = t.withJar();
    const expiredRes = await expiredRetry.post('/api/auth/recovery/complete', completeBody);
    expect(expiredRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await expiredRes.json())).toEqual({ error: 'invalid_code' });
    expect(expiredRes.headers.getSetCookie()).toHaveLength(0);
    expect((await expiredRetry.get('/api/auth/me')).status).toBe(401);
  });

  it('recovery/complete does not reveal account existence via dekProof before validating code', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'no-enum@example.com');
    await setupRecovery(t, body.dekProof);

    expect((await t.withJar().post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');
    const wrongCode = emailCode === '00000000' ? '11111111' : '00000000';

    t.clock.advance(30_000);
    expect(
      (
        await t.withJar().post('/api/auth/recovery/start', {
          email: body.email,
          code: emailCode,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    const basePayload = {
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

    // Unknown email + wrong code + wrong dekProof -> 400 invalid_code
    const unknownRes = await t.withJar().post('/api/auth/recovery/complete', {
      ...basePayload,
      email: 'inexistent-enum@example.com',
      code: wrongCode,
    });
    expect(unknownRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await unknownRes.json())).toEqual({ error: 'invalid_code' });

    // Existing eligible email + wrong code + wrong dekProof -> IDENTICAL 400 invalid_code (NOT 403!)
    const existingWrongCodeRes = await t.withJar().post('/api/auth/recovery/complete', {
      ...basePayload,
      email: body.email,
      code: wrongCode,
    });
    expect(existingWrongCodeRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await existingWrongCodeRes.json())).toEqual({
      error: 'invalid_code',
    });

    // Existing eligible email + VALID code + wrong dekProof -> 403 dek_proof_invalid and code NOT consumed
    const existingRightCodeWrongDek = await t.withJar().post('/api/auth/recovery/complete', {
      ...basePayload,
      email: body.email,
      code: emailCode,
    });
    expect(existingRightCodeWrongDek.status).toBe(403);
    expect(ApiErrorSchema.parse(await existingRightCodeWrongDek.json())).toEqual({
      error: 'dek_proof_invalid',
    });

    // Code is still unconsumed -> valid dekProof succeeds
    const validRes = await t.withJar().post('/api/auth/recovery/complete', {
      ...basePayload,
      email: body.email,
      code: emailCode,
      dekProof: body.dekProof,
    });
    expect(validRes.status).toBe(200);
  });

  it('concurrent recovery/complete retries with same requestId both return 200 without duplicate rotation', async () => {
    const t = await makeApp();
    const { body, totpSecret } = await onboardFull(t, 'concurrent-req@example.com');
    await setupRecovery(t, body.dekProof);

    expect((await t.withJar().post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    t.clock.advance(30_000);
    expect(
      (
        await t.withJar().post('/api/auth/recovery/start', {
          email: body.email,
          code: emailCode,
          totp: totpToken(totpSecret, t.clock.now()),
        })
      ).status,
    ).toBe(200);

    const completeBody = {
      email: body.email,
      code: emailCode,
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

    const c1 = t.withJar();
    const c2 = t.withJar();
    const [r1, r2] = await Promise.all([
      c1.post('/api/auth/recovery/complete', completeBody),
      c2.post('/api/auth/recovery/complete', completeBody),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(await r1.json()).toEqual({ userId: body.userId, stage: 'full' });
    expect(await r2.json()).toEqual({ userId: body.userId, stage: 'full' });

    // Exactly one rotation (1 initial kit + 1 recovery kit, 1 password_changed mail)
    expect(t.mailer.sent.filter((m) => m.tag === 'recovery_kit')).toHaveLength(2);
    expect(t.mailer.sent.filter((m) => m.tag === 'password_changed')).toHaveLength(1);

    // Both clients received valid full sessions
    expect((await c1.get('/api/__test/full')).status).toBe(200);
    expect((await c2.get('/api/__test/full')).status).toBe(200);
  });

  it('recovery/start enforces per-email and per-IP rate limits', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'start-rl@example.com');
    await setupRecovery(t, body.dekProof);

    expect((await t.withJar().post('/api/auth/recovery/request', { email: body.email })).status).toBe(
      204,
    );
    const emailCode = lastCode(t.mailer, 'recovery_code');

    // 10 attempts for the same email from different IPs hit per-email limit on 11th
    for (let i = 0; i < 10; i++) {
      const r = await t.withJar().post(
        '/api/auth/recovery/start',
        { email: body.email, code: emailCode, totp: '000000' },
        { 'x-forwarded-for': `198.51.100.${i + 10}` },
      );
      expect(r.status).toBe(401);
    }

    const eleventh = await t.withJar().post(
      '/api/auth/recovery/start',
      { email: body.email, code: emailCode, totp: '000000' },
      { 'x-forwarded-for': '198.51.100.99' },
    );
    expect(eleventh.status).toBe(429);
    const errBody = ApiErrorSchema.parse(await eleventh.json());
    expect(errBody.error).toBe('rate_limited');
    expect(errBody.retryAfterSec).toBeGreaterThan(0);

    // Per-IP limit (15 / 15 min) across distinct emails
    for (let i = 0; i < 15; i++) {
      const r = await t.withJar().post(
        '/api/auth/recovery/start',
        { email: `ip-start-${i}@example.com`, code: '12345678' },
        { 'x-forwarded-for': '203.0.113.88' },
      );
      expect(r.status).toBe(400);
    }
    const sixteenth = await t.withJar().post(
      '/api/auth/recovery/start',
      { email: 'ip-start-15@example.com', code: '12345678' },
      { 'x-forwarded-for': '203.0.113.88' },
    );
    expect(sixteenth.status).toBe(429);
    expect(ApiErrorSchema.parse(await sixteenth.json()).error).toBe('rate_limited');
  });
});
