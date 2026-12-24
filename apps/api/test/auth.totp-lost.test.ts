import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  ApiErrorSchema,
  b64u,
  type Envelope,
  KDF_DEFAULT,
  LoginResponse,
  MeResponse,
  RecoveryStartResponse,
  TotpConfirmResponse,
  TotpLostConfirmResponse,
  TotpSetupResponse,
} from '@terafolio/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { type AppDeps, noopSyncEvents } from '../src/app.js';
import { withUser } from '../src/db/client.js';
import {
  auditEvents,
  totpBackupCodes,
  totpResetRequests,
  users,
} from '../src/db/schema.js';
import { runMaintenance } from '../src/jobs.js';
import {
  lastCode,
  onboardFull,
  registerAndVerify,
  totpToken,
} from './helpers/fixtures.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function makeDeps(t: TestApp): AppDeps {
  return {
    config: t.config,
    db: t.db,
    mailer: t.mailer,
    clock: t.clock,
    events: noopSyncEvents,
  };
}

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

describe('Auth: fluxul „Am pierdut 2FA”', () => {
  const cleanups: TestApp[] = [];

  async function makeApp(): Promise<TestApp> {
    const t = await createTestApp();
    cleanups.push(t);
    return t;
  }

  afterEach(async () => {
    while (cleanups.length > 0) {
      const t = cleanups.pop();
      if (t) {
        await t.close();
      }
    }
  });

  it('lost-2FA: request → confirm → 7 days → TOTP cleared, next login is onboarding stage', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);
    const { body, totpSecret } = await onboardFull(t, 'lost-2fa@example.com');

    // Autentificare și pe un al doilea dispozitiv ca să verificăm revocarea tuturor sesiunilor
    t.clock.advance(30_000);
    const secondDevice = t.withJar();
    const secondLogin = await secondDevice.post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
      totp: totpToken(totpSecret, t.clock.now()),
    });
    expect(secondLogin.status).toBe(200);

    // 1. Cerere cod „Am pierdut 2FA” de pe un client public (neautentificat)
    const publicClient = t.withJar();
    const reqRes = await publicClient.post('/api/auth/2fa/lost/request', {
      email: '  LOST-2FA@Example.com  ',
    });
    expect(reqRes.status).toBe(204);
    const lostCode = lastCode(t.mailer, 'totp_lost_code');

    // 2. Confirmare cerere
    const confirmAt = t.clock.now();
    const expectedEffectiveAt = new Date(confirmAt.getTime() + 7 * DAY_MS);
    const confirmRes = await publicClient.post('/api/auth/2fa/lost/confirm', {
      email: body.email,
      code: lostCode,
    });
    expect(confirmRes.status).toBe(200);
    const confirmData = TotpLostConfirmResponse.parse(await confirmRes.json());
    expect(confirmData.effectiveAt).toBe(expectedEffectiveAt.toISOString());

    expect(t.mailer.sent.filter((m) => m.tag === 'totp_lost_requested')).toHaveLength(1);
    const eventsAfterConfirm = await withUser(t.db, body.userId, (tx) =>
      tx.select().from(auditEvents),
    );
    expect(eventsAfterConfirm.some((e) => e.type === '2fa_pierdut_cerere')).toBe(true);

    // O a doua confirmare cu un nou cod nu creează cerere duplicată și nu trimite email duplicat
    t.clock.advance(60_000);
    expect(
      (await publicClient.post('/api/auth/2fa/lost/request', { email: body.email })).status,
    ).toBe(204);
    const secondCode = lastCode(t.mailer, 'totp_lost_code');
    const secondConfirmRes = await publicClient.post('/api/auth/2fa/lost/confirm', {
      email: body.email,
      code: secondCode,
    });
    expect(secondConfirmRes.status).toBe(200);
    const secondConfirmData = TotpLostConfirmResponse.parse(await secondConfirmRes.json());
    expect(secondConfirmData.effectiveAt).toBe(expectedEffectiveAt.toISOString());
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_lost_requested')).toHaveLength(1);

    const openRequests = await t.db
      .select()
      .from(totpResetRequests)
      .where(
        and(
          eq(totpResetRequests.userId, body.userId),
          isNull(totpResetRequests.cancelledAt),
          isNull(totpResetRequests.completedAt),
        ),
      );
    expect(openRequests).toHaveLength(1);

    // 3. Avansăm ceasul cu 7 zile și rulăm întreținerea
    t.clock.advance(7 * DAY_MS);
    const report = await runMaintenance(deps);
    expect(report.totpResetsCompleted).toBe(1);

    // Verificăm curățarea completă a stării 2FA în DB
    const [userAfter] = await t.db
      .select({
        totpSecretEnc: users.totpSecretEnc,
        totpPendingEnc: users.totpPendingEnc,
        totpEnabledAt: users.totpEnabledAt,
        totpLastCounter: users.totpLastCounter,
      })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(userAfter).toEqual({
      totpSecretEnc: null,
      totpPendingEnc: null,
      totpEnabledAt: null,
      totpLastCounter: null,
    });

    const backupRows = await t.db
      .select()
      .from(totpBackupCodes)
      .where(eq(totpBackupCodes.userId, body.userId));
    expect(backupRows).toHaveLength(0);

    // Toate sesiunile existente au fost revocate
    expect((await t.get('/api/auth/me')).status).toBe(401);
    expect((await secondDevice.get('/api/auth/me')).status).toBe(401);

    // Email de finalizare și audit '2fa_resetat'
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_reset_done')).toHaveLength(1);
    const eventsAfterReset = await withUser(t.db, body.userId, (tx) =>
      tx.select().from(auditEvents),
    );
    const resetAudit = eventsAfterReset.find((e) => e.type === '2fa_resetat');
    expect(resetAudit).toBeDefined();
    expect(resetAudit?.ipTrunc).toBe('0.0.0.0');
    expect(resetAudit?.userAgent).toBe('system');

    // Idempotența runMaintenance: a doua rulare nu mai completează nimic și nu trimite email duplicat
    const secondReport = await runMaintenance(deps);
    expect(secondReport.totpResetsCompleted).toBe(0);
    expect(secondReport.remindersSent).toBe(0);
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_reset_done')).toHaveLength(1);

    // 4. Următoarea conectare reușește în stage: 'onboarding' (obligând reconfigurarea 2FA)
    const freshClient = t.withJar();
    const loginRes = await freshClient.post('/api/auth/login', {
      email: body.email,
      authKey: body.authKey,
    });
    expect(loginRes.status).toBe(200);
    const loginData = LoginResponse.parse(await loginRes.json());
    expect(loginData).toEqual({
      userId: body.userId,
      stage: 'onboarding',
    });

    const meRes = await freshClient.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    const me = MeResponse.parse(await meRes.json());
    expect(me.stage).toBe('onboarding');
    expect(me.totpEnabled).toBe(false);
    expect(me.pendingTotpReset).toBeNull();

    // Utilizatorul își poate reconfigura 2FA și reveni în stage: 'full'
    const setupRes = await freshClient.post('/api/auth/2fa/setup');
    expect(setupRes.status).toBe(200);
    const setup = TotpSetupResponse.parse(await setupRes.json());
    const reconfirmRes = await freshClient.post('/api/auth/2fa/confirm', {
      totp: totpToken(setup.secret, t.clock.now()),
    });
    expect(reconfirmRes.status).toBe(200);
    expect(TotpConfirmResponse.parse(await reconfirmRes.json()).backupCodes).toHaveLength(10);
    expect((await freshClient.get('/api/__test/full')).status).toBe(200);
  });

  it('cancel from a logged-in device stops the reset', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);
    const { body } = await onboardFull(t, 'cancel-2fa@example.com');

    // Cerere și confirmare
    const publicClient = t.withJar();
    expect(
      (await publicClient.post('/api/auth/2fa/lost/request', { email: body.email })).status,
    ).toBe(204);
    const code = lastCode(t.mailer, 'totp_lost_code');
    expect(
      (await publicClient.post('/api/auth/2fa/lost/confirm', { email: body.email, code })).status,
    ).toBe(200);

    // Anulare de pe dispozitivul autentificat ('full')
    const cancelRes = await t.post('/api/auth/2fa/lost/cancel');
    expect(cancelRes.status).toBe(204);

    // Audit '2fa_pierdut_anulat' înregistrat o singură dată
    const eventsAfterCancel = await withUser(t.db, body.userId, (tx) =>
      tx.select().from(auditEvents),
    );
    expect(eventsAfterCancel.filter((e) => e.type === '2fa_pierdut_anulat')).toHaveLength(1);

    // O a doua anulare (fără cerere deschisă) răspunde 204 și nu adaugă audit duplicat
    expect((await t.post('/api/auth/2fa/lost/cancel')).status).toBe(204);
    const eventsAfterSecondCancel = await withUser(t.db, body.userId, (tx) =>
      tx.select().from(auditEvents),
    );
    expect(eventsAfterSecondCancel.filter((e) => e.type === '2fa_pierdut_anulat')).toHaveLength(1);

    // După 7 zile, întreținerea NU resetează 2FA
    t.clock.advance(7 * DAY_MS);
    const report = await runMaintenance(deps);
    expect(report.totpResetsCompleted).toBe(0);
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_reset_done')).toHaveLength(0);

    const [userRow] = await t.db
      .select({
        totpEnabledAt: users.totpEnabledAt,
        totpSecretEnc: users.totpSecretEnc,
      })
      .from(users)
      .where(eq(users.id, body.userId));
    expect(userRow?.totpEnabledAt).not.toBeNull();
    expect(userRow?.totpSecretEnc).not.toBeNull();

    // Sesiunea activă rămâne validă
    expect((await t.get('/api/auth/me')).status).toBe(200);

    // Neautentificat -> 401, sesiune onboarding -> 403
    expect((await t.withJar().post('/api/auth/2fa/lost/cancel')).status).toBe(401);
    const onbClient = t.withJar();
    await registerAndVerify(onbClient, 'onb-cancel@example.com');
    const onbRes = await onbClient.post('/api/auth/2fa/lost/cancel');
    expect(onbRes.status).toBe(403);
    expect(ApiErrorSchema.parse(await onbRes.json())).toEqual({ error: 'onboarding_required' });
  });

  it('me.pendingTotpReset exposes effectiveAt', async () => {
    const t = await makeApp();
    const { body } = await onboardFull(t, 'me-pending@example.com');

    // Înainte de cerere: null
    const meBefore = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(meBefore.pendingTotpReset).toBeNull();

    // După request, înainte de confirm: încă null
    const publicClient = t.withJar();
    expect(
      (await publicClient.post('/api/auth/2fa/lost/request', { email: body.email })).status,
    ).toBe(204);
    const meRequested = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(meRequested.pendingTotpReset).toBeNull();

    // După confirm: expune { effectiveAt }
    const code = lastCode(t.mailer, 'totp_lost_code');
    const confirmRes = await publicClient.post('/api/auth/2fa/lost/confirm', {
      email: body.email,
      code,
    });
    expect(confirmRes.status).toBe(200);
    const { effectiveAt } = TotpLostConfirmResponse.parse(await confirmRes.json());

    const mePending = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(mePending.pendingTotpReset).toEqual({ effectiveAt });

    // După anulare: revine la null
    expect((await t.post('/api/auth/2fa/lost/cancel')).status).toBe(204);
    const meAfterCancel = MeResponse.parse(await (await t.get('/api/auth/me')).json());
    expect(meAfterCancel.pendingTotpReset).toBeNull();
  });

  it('after reset, recovery/start works without TOTP (2FA not configured)', async () => {
    const t = await makeApp();
    const deps = makeDeps(t);
    const { body } = await onboardFull(t, 'recover-after-reset@example.com');

    const recoverySalt = b64u.encode(randomBytes(16));
    const wrappedDekRecovery = fakeEnvelope();
    const rotateRes = await t.post('/api/recovery-code/rotate', {
      dekProof: body.dekProof,
      recoverySalt,
      wrappedDekRecovery,
      recoveryCode: fakeRecoveryCode(),
    });
    expect(rotateRes.status).toBe(204);

    // Înainte de resetarea 2FA, recovery/start fără TOTP cere 2FA (401 totp_required)
    const pub = t.withJar();
    expect((await pub.post('/api/auth/recovery/request', { email: body.email })).status).toBe(204);
    const recCodeBefore = lastCode(t.mailer, 'recovery_code');
    const blockedStart = await pub.post('/api/auth/recovery/start', {
      email: body.email,
      code: recCodeBefore,
    });
    expect(blockedStart.status).toBe(401);
    expect(ApiErrorSchema.parse(await blockedStart.json())).toEqual({ error: 'totp_required' });

    // Executăm fluxul „Am pierdut 2FA” + 7 zile + întreținere
    expect((await pub.post('/api/auth/2fa/lost/request', { email: body.email })).status).toBe(204);
    const lostCode = lastCode(t.mailer, 'totp_lost_code');
    expect(
      (await pub.post('/api/auth/2fa/lost/confirm', { email: body.email, code: lostCode })).status,
    ).toBe(200);

    t.clock.advance(7 * DAY_MS);
    const report = await runMaintenance(deps);
    expect(report.totpResetsCompleted).toBe(1);

    // Acum recovery/start funcționează FĂRĂ TOTP (deoarece 2FA a fost resetat)
    expect((await pub.post('/api/auth/recovery/request', { email: body.email })).status).toBe(204);
    const recCodeAfter = lastCode(t.mailer, 'recovery_code');
    const startRes = await pub.post('/api/auth/recovery/start', {
      email: body.email,
      code: recCodeAfter,
    });
    expect(startRes.status).toBe(200);
    expect(RecoveryStartResponse.parse(await startRes.json())).toEqual({
      userId: body.userId,
      recoverySalt,
      wrappedDekRecovery,
    });

    // Iar recovery/complete poate finaliza recuperarea cu dekProof valid
    const completeRes = await pub.post('/api/auth/recovery/complete', {
      email: body.email,
      code: recCodeAfter,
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
    expect(completeRes.status).toBe(200);
  });

  it('anti-enumeration, rate-limit, code errors and concurrent confirm protection', async () => {
    const t = await makeApp();

    // Email inexistent -> 204, niciun email
    expect(
      (await t.post('/api/auth/2fa/lost/request', { email: 'nobody@example.com' })).status,
    ).toBe(204);
    expect(t.mailer.sent).toHaveLength(0);

    // Utilizator fără 2FA activat -> 204, niciun email
    const noTotpClient = t.withJar();
    const { body: noTotpBody } = await registerAndVerify(noTotpClient, 'nototp@example.com');
    expect(
      (await t.withJar().post('/api/auth/2fa/lost/request', { email: noTotpBody.email })).status,
    ).toBe(204);
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_lost_code')).toHaveLength(0);

    // Utilizator dezactivat -> 204, niciun email
    const disabledClient = t.withJar();
    const { body: disabledBody } = await onboardFull(disabledClient, 'disabled-2fa@example.com');
    await t.db
      .update(users)
      .set({ disabledAt: t.clock.now() })
      .where(eq(users.id, disabledBody.userId));
    expect(
      (await t.withJar().post('/api/auth/2fa/lost/request', { email: disabledBody.email })).status,
    ).toBe(204);
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_lost_code')).toHaveLength(0);

    // Confirmare cu email necunoscut sau fără 2FA -> 400 invalid_code
    const unknownConfirm = await t.withJar().post('/api/auth/2fa/lost/confirm', {
      email: 'nobody@example.com',
      code: '12345678',
    });
    expect(unknownConfirm.status).toBe(400);
    expect(ApiErrorSchema.parse(await unknownConfirm.json())).toEqual({ error: 'invalid_code' });

    // Rate limit 3 / oră per email: a 4-a cerere tot 204, dar nu trimite al 4-lea email
    const activeClient = t.withJar();
    const { body } = await onboardFull(activeClient, 'rl-lost@example.com');
    for (let i = 0; i < 4; i++) {
      const r = await t.withJar().post('/api/auth/2fa/lost/request', { email: body.email });
      expect(r.status).toBe(204);
    }
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_lost_code')).toHaveLength(3);

    // Cod greșit de 5 ori -> uniform invalid_code (anti-enumerare), iar a 6-a încercare cu codul corect rămâne blocată intern
    const latestCode = lastCode(t.mailer, 'totp_lost_code');
    const wrongCode = latestCode === '00000000' ? '11111111' : '00000000';
    for (let i = 0; i < 5; i++) {
      const res = await t.withJar().post('/api/auth/2fa/lost/confirm', {
        email: body.email,
        code: wrongCode,
      });
      expect(res.status).toBe(400);
      expect(ApiErrorSchema.parse(await res.json())).toEqual({ error: 'invalid_code' });
    }
    const sixthRight = await t.withJar().post('/api/auth/2fa/lost/confirm', {
      email: body.email,
      code: latestCode,
    });
    expect(sixthRight.status).toBe(400);
    expect(ApiErrorSchema.parse(await sixthRight.json())).toEqual({ error: 'invalid_code' });

    // Avansăm peste fereastra de 1 oră, cerem cod nou, expirăm după 15 minute -> uniform invalid_code
    t.clock.advance(61 * 60 * 1000);
    expect(
      (await t.withJar().post('/api/auth/2fa/lost/request', { email: body.email })).status,
    ).toBe(204);
    const expCode = lastCode(t.mailer, 'totp_lost_code');
    t.clock.advance(16 * 60 * 1000);
    const expRes = await t.withJar().post('/api/auth/2fa/lost/confirm', {
      email: body.email,
      code: expCode,
    });
    expect(expRes.status).toBe(400);
    expect(ApiErrorSchema.parse(await expRes.json())).toEqual({ error: 'invalid_code' });

    // Confirmări concurente cu același cod: cel mult o cerere deschisă și cel mult un email
    expect(
      (await t.withJar().post('/api/auth/2fa/lost/request', { email: body.email })).status,
    ).toBe(204);
    const concCode = lastCode(t.mailer, 'totp_lost_code');
    const [r1, r2] = await Promise.all([
      t.withJar().post('/api/auth/2fa/lost/confirm', { email: body.email, code: concCode }),
      t.withJar().post('/api/auth/2fa/lost/confirm', { email: body.email, code: concCode }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 400]);

    const openRows = await t.db
      .select()
      .from(totpResetRequests)
      .where(
        and(
          eq(totpResetRequests.userId, body.userId),
          isNull(totpResetRequests.cancelledAt),
          isNull(totpResetRequests.completedAt),
        ),
      );
    expect(openRows).toHaveLength(1);
    expect(t.mailer.sent.filter((m) => m.tag === 'totp_lost_requested')).toHaveLength(1);
  });
});
