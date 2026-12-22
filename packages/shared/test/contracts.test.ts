import { describe, expect, it } from 'vitest';
import {
  AcceptTermsBody,
  ApiErrorSchema,
  B64u16,
  B64u32,
  ChangeSchema,
  ConflictEntrySchema,
  DeviceResetCompleteBody,
  EnvelopeSchema,
  ERROR_CODES,
  ErrorCodeSchema,
  HKDF_INFO,
  KDF_DEFAULT,
  KdfParamsSchema,
  KEY_VERSION,
  LEGAL_VERSION,
  LoginBody,
  LoginResponse,
  LONG_TEXT_FIELDS,
  MeResponse,
  PasswordChangeBody,
  PIN_KDF,
  PreloginBody,
  PreloginResponse,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  ProfileDataSchema,
  PullQuery,
  PullResponse,
  PushBody,
  PushResponse,
  RecoveryCompleteBody,
  RecoveryRequestBody,
  RecoveryRotateBody,
  RecoveryStartBody,
  RecoveryStartResponse,
  RegisterBody,
  TotpConfirmBody,
  TotpConfirmResponse,
  TotpLostConfirmBody,
  TotpLostConfirmResponse,
  TotpLostRequestBody,
  TotpSetupBody,
  TotpSetupResponse,
  UnlockBody,
  UnlockResponse,
  VerifyEmailBody,
  aadRecord,
  aadWrap,
  b64u,
  createRecordPayloadSchema,
  type ConflictEntry,
  type EntityKind,
  type ErrorCode,
  type ProfileData,
  type RecordPayload,
} from '../src/index.js';

const b16 = b64u.encode(new Uint8Array(16).fill(1));
const b32 = b64u.encode(new Uint8Array(32).fill(2));
const iv12 = b64u.encode(new Uint8Array(12).fill(3));
const validEnvelope = { v: 1 as const, iv: iv12, ct: b64u.encode(new Uint8Array(48).fill(4)) };
const validRecoveryCode = 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789';

describe('crypto constants and AAD', () => {
  it('aad strings are exact', () => {
    expect(aadWrap('u1', 'pin')).toBe('dc/v1|u1|wrap|pin|1');
    expect(aadRecord('u1', 'r1')).toBe('dc/v1|u1|rec|r1|1');
  });

  it('aadWrap supports all wrap kinds and explicit keyVersion', () => {
    expect(aadWrap('u1', 'password')).toBe('dc/v1|u1|wrap|password|1');
    expect(aadWrap('u1', 'recovery')).toBe('dc/v1|u1|wrap|recovery|1');
    expect(aadWrap('u1', 'pin', 2)).toBe('dc/v1|u1|wrap|pin|2');
    expect(aadRecord('u1', 'r1', 3)).toBe('dc/v1|u1|rec|r1|3');
  });

  it('KDF constants are pinned', () => {
    expect(KEY_VERSION).toBe(1);
    expect(KDF_DEFAULT).toEqual({ alg: 'argon2id', m: 65536, t: 3, p: 1 });
    expect(PIN_KDF).toEqual({ alg: 'argon2id', m: 32768, t: 2, p: 1 });
    expect(HKDF_INFO).toEqual({
      auth: 'dc/v1/auth',
      kek: 'dc/v1/kek',
      recovery: 'dc/v1/recovery',
      pin: 'dc/v1/pin',
      dekProof: 'dc/v1/dek-proof',
    });
  });

  it('KdfParamsSchema validates valid params and rejects invalid ones', () => {
    expect(KdfParamsSchema.parse(KDF_DEFAULT)).toEqual(KDF_DEFAULT);
    expect(KdfParamsSchema.parse(PIN_KDF)).toEqual(PIN_KDF);
    expect(KdfParamsSchema.safeParse({ alg: 'scrypt', m: 65536, t: 3, p: 1 }).success).toBe(false);
    expect(KdfParamsSchema.safeParse({ alg: 'argon2id', m: 0, t: 3, p: 1 }).success).toBe(false);
    expect(KdfParamsSchema.safeParse({ alg: 'argon2id', m: 65536, t: 1.5, p: 1 }).success).toBe(
      false,
    );
  });

  it('KdfParamsSchema bounds t to 1..10, p to 1..4 and m to at most 1_048_576', () => {
    const ok = (m: number, t: number, p: number) =>
      KdfParamsSchema.safeParse({ alg: 'argon2id', m, t, p }).success;
    expect(ok(1_048_576, 10, 4)).toBe(true);
    expect(ok(1_048_577, 3, 1)).toBe(false);
    expect(ok(65536, 11, 1)).toBe(false);
    expect(ok(65536, 0, 1)).toBe(false);
    expect(ok(65536, 3, 5)).toBe(false);
    expect(ok(65536, 3, 0)).toBe(false);
  });
});

describe('base64url primitives and EnvelopeSchema', () => {
  it('B64u16 accepts exact 16 decoded bytes and rejects invalid length or chars', () => {
    expect(B64u16.safeParse(b16).success).toBe(true);
    expect(B64u16.safeParse(b64u.encode(new Uint8Array(15))).success).toBe(false);
    expect(B64u16.safeParse(b64u.encode(new Uint8Array(17))).success).toBe(false);
    expect(B64u16.safeParse(`${b16}=`).success).toBe(false);
    expect(B64u16.safeParse(`${b16.slice(0, -1)}+`).success).toBe(false);
    expect(B64u16.safeParse('').success).toBe(false);
  });

  it('B64u32 accepts exact 32 decoded bytes and rejects invalid length or chars', () => {
    expect(B64u32.safeParse(b32).success).toBe(true);
    expect(B64u32.safeParse(b64u.encode(new Uint8Array(31))).success).toBe(false);
    expect(B64u32.safeParse(b64u.encode(new Uint8Array(33))).success).toBe(false);
    expect(B64u32.safeParse(`${b32}=`).success).toBe(false);
    expect(B64u32.safeParse(`${b32.slice(0, -1)}/`).success).toBe(false);
  });

  it('EnvelopeSchema validates v=1, 16-char b64u iv (12 bytes), and non-empty b64u ct', () => {
    expect(EnvelopeSchema.parse(validEnvelope)).toEqual(validEnvelope);
    expect(EnvelopeSchema.safeParse({ ...validEnvelope, v: 2 }).success).toBe(false);
    expect(EnvelopeSchema.safeParse({ ...validEnvelope, iv: iv12.slice(0, 15) }).success).toBe(
      false,
    );
    expect(
      EnvelopeSchema.safeParse({ ...validEnvelope, iv: `${iv12.slice(0, 15)}+` }).success,
    ).toBe(false);
    expect(EnvelopeSchema.safeParse({ ...validEnvelope, ct: '' }).success).toBe(false);
    expect(EnvelopeSchema.safeParse({ ...validEnvelope, ct: 'a' }).success).toBe(false);
    expect(EnvelopeSchema.safeParse({ ...validEnvelope, ct: 'ab+c' }).success).toBe(false);
  });
});

describe('errors', () => {
  it('validates all defined ErrorCode values and ApiErrorSchema', () => {
    const expectedCodes: ErrorCode[] = [
      'invalid_input',
      'unauthorized',
      'forbidden',
      'totp_required',
      'invalid_credentials',
      'invalid_code',
      'code_expired',
      'too_many_attempts',
      'rate_limited',
      'email_taken',
      'onboarding_required',
      'dek_proof_invalid',
      'conflict',
      'payload_too_large',
      'quota_exceeded',
      'email_unverified',
      'invalid_iv',
      'not_found',
      'cannot_revoke_current',
      'invalid_confirmation',
      'account_deleted',
      'terms_outdated',
      'internal',
    ];
    expect([...ERROR_CODES]).toEqual(expectedCodes);
    for (const code of expectedCodes) {
      expect(ErrorCodeSchema.parse(code)).toBe(code);
    }

    expect(ApiErrorSchema.parse({ error: 'rate_limited', retryAfterSec: 60 })).toEqual({
      error: 'rate_limited',
      retryAfterSec: 60,
    });
    expect(ApiErrorSchema.parse({ error: 'unauthorized' })).toEqual({ error: 'unauthorized' });
    expect(ApiErrorSchema.safeParse({ error: 'unknown_error' }).success).toBe(false);
    expect(ApiErrorSchema.safeParse({ error: 'rate_limited', retryAfterSec: -1 }).success).toBe(
      false,
    );
  });
});

describe('auth API schemas', () => {
  it('email is trimmed and lowercased', () => {
    expect(PreloginBody.parse({ email: ' Ana@Example.com ' }).email).toBe('ana@example.com');
  });

  it('rejects invalid or overly long emails', () => {
    expect(PreloginBody.safeParse({ email: 'not-an-email' }).success).toBe(false);
    const longEmail = `${'a'.repeat(245)}@example.com`;
    expect(longEmail.length).toBeGreaterThan(254);
    expect(PreloginBody.safeParse({ email: longEmail }).success).toBe(false);
  });

  it('accepts a new recovery code without sending it to the server', () => {
    const rotate = RecoveryRotateBody.parse({
      dekProof: b32,
      recoverySalt: b16,
      wrappedDekRecovery: validEnvelope,
    });
    expect(rotate).not.toHaveProperty('recoveryCode');
    const complete = RecoveryCompleteBody.parse({
      email: 'ana@example.com',
      code: '87654321',
      requestId: crypto.randomUUID(),
      dekProof: b32,
      newAuthKey: b32,
      newKdfSalt: b16,
      newKdfParams: KDF_DEFAULT,
      newWrappedDekPassword: validEnvelope,
      newRecoverySalt: b16,
      newWrappedDekRecovery: validEnvelope,
    });
    expect(complete).not.toHaveProperty('newRecoveryCode');
  });

  it('recovery code format is 8 groups of 4', () => {
    expect(RecoveryRotateBody.shape.recoveryCode.safeParse(validRecoveryCode).success).toBe(true);
    expect(
      RecoveryRotateBody.shape.recoveryCode.safeParse('IBCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789')
        .success,
    ).toBe(false);
    expect(
      RecoveryRotateBody.shape.recoveryCode.safeParse('LBCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789')
        .success,
    ).toBe(false);
    expect(
      RecoveryRotateBody.shape.recoveryCode.safeParse('OBCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789')
        .success,
    ).toBe(false);
    expect(
      RecoveryRotateBody.shape.recoveryCode.safeParse('UBCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789')
        .success,
    ).toBe(false);
    expect(
      RecoveryRotateBody.shape.recoveryCode.safeParse('abcd-efgh-jkmn-pqrs-tvwx-yz01-2345-6789')
        .success,
    ).toBe(false);
    expect(
      RecoveryRotateBody.shape.recoveryCode.safeParse('ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345').success,
    ).toBe(false);
  });

  it('caps BackupCodeSchema at 64 chars and wrapped DEK envelope ct at 256 chars', () => {
    const userId = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const oversizedCt = 'A'.repeat(260);
    const oversizedEnv = { v: 1 as const, iv: iv12, ct: oversizedCt };
    const maxAllowedEnv = { v: 1 as const, iv: iv12, ct: 'A'.repeat(256) };

    expect(
      LoginBody.safeParse({ email: 'a@b.ro', authKey: b32, backupCode: 'A'.repeat(64) }).success,
    ).toBe(true);
    expect(
      LoginBody.safeParse({ email: 'a@b.ro', authKey: b32, backupCode: 'A'.repeat(65) }).success,
    ).toBe(false);
    expect(TotpSetupBody.safeParse({ backupCode: 'A'.repeat(65) }).success).toBe(false);
    expect(
      RecoveryStartBody.safeParse({
        email: 'a@b.ro',
        code: '12345678',
        backupCode: 'A'.repeat(65),
      }).success,
    ).toBe(false);

    expect(
      RegisterBody.safeParse({
        userId,
        email: 'a@b.ro',
        authKey: b32,
        kdfSalt: b16,
        kdfParams: KDF_DEFAULT,
        wrappedDekPassword: maxAllowedEnv,
        dekProof: b32,
        termsVersion: LEGAL_VERSION,
      }).success,
    ).toBe(true);
    expect(
      RegisterBody.safeParse({
        userId,
        email: 'a@b.ro',
        authKey: b32,
        kdfSalt: b16,
        kdfParams: KDF_DEFAULT,
        wrappedDekPassword: oversizedEnv,
        dekProof: b32,
        termsVersion: LEGAL_VERSION,
      }).success,
    ).toBe(false);

    expect(
      LoginResponse.safeParse({ userId, stage: 'full', wrappedDekPassword: oversizedEnv }).success,
    ).toBe(false);
    expect(UnlockResponse.safeParse({ userId, wrappedDekPassword: oversizedEnv }).success).toBe(
      false,
    );
    expect(
      RecoveryRotateBody.safeParse({
        dekProof: b32,
        recoverySalt: b16,
        wrappedDekRecovery: oversizedEnv,
        recoveryCode: validRecoveryCode,
      }).success,
    ).toBe(false);
    expect(
      PasswordChangeBody.safeParse({
        currentAuthKey: b32,
        newAuthKey: b32,
        newKdfSalt: b16,
        newKdfParams: KDF_DEFAULT,
        newWrappedDekPassword: oversizedEnv,
        dekProof: b32,
      }).success,
    ).toBe(false);
    expect(
      RecoveryStartResponse.safeParse({
        userId,
        recoverySalt: b16,
        wrappedDekRecovery: oversizedEnv,
      }).success,
    ).toBe(false);
    expect(
      RecoveryCompleteBody.safeParse({
        email: 'a@b.ro',
        code: '12345678',
        requestId,
        dekProof: b32,
        newAuthKey: b32,
        newKdfSalt: b16,
        newKdfParams: KDF_DEFAULT,
        newWrappedDekPassword: oversizedEnv,
        newRecoverySalt: b16,
        newWrappedDekRecovery: validEnvelope,
        newRecoveryCode: validRecoveryCode,
      }).success,
    ).toBe(false);
    expect(
      RecoveryCompleteBody.safeParse({
        email: 'a@b.ro',
        code: '12345678',
        requestId,
        dekProof: b32,
        newAuthKey: b32,
        newKdfSalt: b16,
        newKdfParams: KDF_DEFAULT,
        newWrappedDekPassword: validEnvelope,
        newRecoverySalt: b16,
        newWrappedDekRecovery: oversizedEnv,
        newRecoveryCode: validRecoveryCode,
      }).success,
    ).toBe(false);
    expect(
      DeviceResetCompleteBody.safeParse({
        code: '12345678',
        dekProof: b32,
        newAuthKey: b32,
        newKdfSalt: b16,
        newKdfParams: KDF_DEFAULT,
        newWrappedDekPassword: oversizedEnv,
      }).success,
    ).toBe(false);
  });

  it('validates all auth request and response schemas', () => {
    const userId = crypto.randomUUID();
    const requestId = crypto.randomUUID();

    expect(PreloginResponse.parse({ kdfSalt: b16, kdfParams: KDF_DEFAULT })).toEqual({
      kdfSalt: b16,
      kdfParams: KDF_DEFAULT,
    });

    expect(
      RegisterBody.parse({
        userId,
        email: '  Test@Example.com ',
        authKey: b32,
        kdfSalt: b16,
        kdfParams: KDF_DEFAULT,
        wrappedDekPassword: validEnvelope,
        dekProof: b32,
        termsVersion: LEGAL_VERSION,
      }).email,
    ).toBe('test@example.com');

    expect(VerifyEmailBody.safeParse({ code: '12345678' }).success).toBe(true);
    expect(VerifyEmailBody.safeParse({ code: '1234567' }).success).toBe(false);
    expect(VerifyEmailBody.safeParse({ code: '1234567a' }).success).toBe(false);

    expect(TotpSetupBody.parse({})).toEqual({});
    expect(TotpSetupBody.parse({ totp: '123456' })).toEqual({ totp: '123456' });
    expect(TotpSetupBody.safeParse({ totp: '12345' }).success).toBe(false);
    expect(
      TotpSetupResponse.parse({
        secret: 'JBSWY3DPEHPK3PXP',
        otpauthUri: 'otpauth://totp/DosareClienti:ana@example.com?secret=JBSWY3DPEHPK3PXP',
      }),
    ).toBeDefined();

    expect(TotpConfirmBody.parse({ totp: '654321' })).toEqual({ totp: '654321' });
    expect(
      TotpConfirmResponse.safeParse({
        backupCodes: Array.from({ length: 10 }, (_, i) => `CODE-${i}`),
      }).success,
    ).toBe(true);
    expect(
      TotpConfirmResponse.safeParse({
        backupCodes: Array.from({ length: 9 }, (_, i) => `CODE-${i}`),
      }).success,
    ).toBe(false);

    expect(LoginBody.parse({ email: 'Ana@Example.com', authKey: b32, totp: '123456' }).email).toBe(
      'ana@example.com',
    );
    expect(LoginResponse.parse({ userId, stage: 'onboarding' })).toEqual({
      userId,
      stage: 'onboarding',
    });
    expect(
      LoginResponse.parse({ userId, stage: 'full', wrappedDekPassword: validEnvelope }),
    ).toEqual({
      userId,
      stage: 'full',
      wrappedDekPassword: validEnvelope,
    });

    expect(UnlockBody.parse({ authKey: b32 })).toEqual({ authKey: b32 });
    expect(UnlockResponse.parse({ userId, wrappedDekPassword: validEnvelope })).toEqual({
      userId,
      wrappedDekPassword: validEnvelope,
    });

    expect(
      MeResponse.parse({
        userId,
        email: 'ana@example.com',
        stage: 'full',
        emailVerified: true,
        totpEnabled: true,
        recoverySet: true,
        kdfSalt: b16,
        kdfParams: KDF_DEFAULT,
        pendingTotpReset: null,
        termsVersion: LEGAL_VERSION,
      }).pendingTotpReset,
    ).toBeNull();
    expect(
      MeResponse.parse({
        userId,
        email: 'ana@example.com',
        stage: 'full',
        emailVerified: true,
        totpEnabled: true,
        recoverySet: true,
        kdfSalt: b16,
        kdfParams: KDF_DEFAULT,
        pendingTotpReset: { effectiveAt: '2026-12-20T12:00:00.000Z' },
        termsVersion: null,
      }).pendingTotpReset,
    ).toEqual({ effectiveAt: '2026-12-20T12:00:00.000Z' });

    expect(
      RecoveryRotateBody.parse({
        dekProof: b32,
        recoverySalt: b16,
        wrappedDekRecovery: validEnvelope,
        recoveryCode: validRecoveryCode,
      }),
    ).toBeDefined();

    expect(
      PasswordChangeBody.parse({
        currentAuthKey: b32,
        newAuthKey: b32,
        newKdfSalt: b16,
        newKdfParams: KDF_DEFAULT,
        newWrappedDekPassword: validEnvelope,
        dekProof: b32,
      }),
    ).toBeDefined();

    expect(RecoveryRequestBody.parse({ email: 'Ana@Example.com' }).email).toBe('ana@example.com');
    expect(
      RecoveryStartBody.parse({ email: 'Ana@Example.com', code: '87654321', backupCode: 'BK-01' })
        .email,
    ).toBe('ana@example.com');
    expect(
      RecoveryStartResponse.parse({
        userId,
        recoverySalt: b16,
        wrappedDekRecovery: validEnvelope,
      }),
    ).toBeDefined();

    expect(
      RecoveryCompleteBody.parse({
        email: 'Ana@Example.com',
        code: '87654321',
        requestId,
        dekProof: b32,
        newAuthKey: b32,
        newKdfSalt: b16,
        newKdfParams: KDF_DEFAULT,
        newWrappedDekPassword: validEnvelope,
        newRecoverySalt: b16,
        newWrappedDekRecovery: validEnvelope,
        newRecoveryCode: validRecoveryCode,
      }).email,
    ).toBe('ana@example.com');

    expect(
      DeviceResetCompleteBody.parse({
        code: '87654321',
        dekProof: b32,
        newAuthKey: b32,
        newKdfSalt: b16,
        newKdfParams: KDF_DEFAULT,
        newWrappedDekPassword: validEnvelope,
      }),
    ).toBeDefined();

    expect(TotpLostRequestBody.parse({ email: 'Ana@Example.com' }).email).toBe('ana@example.com');
    expect(TotpLostConfirmBody.parse({ email: 'Ana@Example.com', code: '87654321' }).email).toBe(
      'ana@example.com',
    );
    expect(TotpLostConfirmResponse.parse({ effectiveAt: '2026-12-20T12:00:00.000Z' })).toEqual({
      effectiveAt: '2026-12-20T12:00:00.000Z',
    });
  });
});

describe('sync API schemas', () => {
  it('change: envelope null iff deleted', () => {
    expect(
      ChangeSchema.safeParse({
        id: crypto.randomUUID(),
        baseSeq: 0,
        envelope: null,
        deleted: false,
      }).success,
    ).toBe(false);
    expect(
      ChangeSchema.safeParse({
        id: crypto.randomUUID(),
        baseSeq: 0,
        envelope: validEnvelope,
        deleted: true,
      }).success,
    ).toBe(false);
    expect(
      ChangeSchema.safeParse({
        id: crypto.randomUUID(),
        baseSeq: 0,
        envelope: null,
        deleted: true,
      }).success,
    ).toBe(true);
    expect(
      ChangeSchema.safeParse({
        id: crypto.randomUUID(),
        baseSeq: 0,
        envelope: validEnvelope,
        deleted: false,
      }).success,
    ).toBe(true);
  });

  it('ChangeSchema enforces max 262144 chars for ct', () => {
    const id = crypto.randomUUID();
    const maxCt = 'A'.repeat(262144);
    const overMaxCt = 'A'.repeat(262148);
    expect(
      ChangeSchema.safeParse({
        id,
        baseSeq: 1,
        envelope: { v: 1, iv: iv12, ct: maxCt },
        deleted: false,
      }).success,
    ).toBe(true);
    expect(
      ChangeSchema.safeParse({
        id,
        baseSeq: 1,
        envelope: { v: 1, iv: iv12, ct: overMaxCt },
        deleted: false,
      }).success,
    ).toBe(false);
  });

  it('PushBody enforces 1..200 changes and PushResponse validates ok and conflict', () => {
    const change = {
      id: crypto.randomUUID(),
      baseSeq: 0,
      envelope: validEnvelope,
      deleted: false,
    };
    expect(PushBody.safeParse({ changes: [] }).success).toBe(false);
    expect(PushBody.safeParse({ changes: [change] }).success).toBe(true);
    expect(PushBody.safeParse({ changes: Array.from({ length: 201 }, () => change) }).success).toBe(
      false,
    );

    const parsed = PushResponse.parse({
      results: [
        { id: change.id, status: 'ok', seq: 1 },
        {
          id: crypto.randomUUID(),
          status: 'conflict',
          current: { seq: 2, envelope: validEnvelope, deleted: false },
        },
      ],
    });
    expect(parsed.results).toHaveLength(2);
  });

  it('PullQuery coerces query strings, accepts numbers, defaults limit=500, and rejects invalid', () => {
    expect(PullQuery.parse({ since: '0' })).toEqual({ since: 0, limit: 500 });
    expect(PullQuery.parse({ since: '42', limit: '100' })).toEqual({ since: 42, limit: 100 });
    expect(PullQuery.parse({ since: 10, limit: 1000 })).toEqual({ since: 10, limit: 1000 });
    expect(PullQuery.safeParse({}).success).toBe(false);
    expect(PullQuery.safeParse({ since: '' }).success).toBe(false);
    expect(PullQuery.safeParse({ since: '0', limit: '' }).success).toBe(false);
    expect(PullQuery.safeParse({ since: '-1' }).success).toBe(false);
    expect(PullQuery.safeParse({ since: '0', limit: '0' }).success).toBe(false);
    expect(PullQuery.safeParse({ since: '0', limit: '1001' }).success).toBe(false);
    expect(PullQuery.safeParse({ since: '1.5' }).success).toBe(false);
    expect(PullQuery.safeParse({ since: null }).success).toBe(false);
    expect(PullQuery.safeParse({ since: true }).success).toBe(false);
  });

  it('PullResponse validates records, lastSeq, hasMore', () => {
    const res = PullResponse.parse({
      records: [
        { id: crypto.randomUUID(), seq: 1, envelope: validEnvelope, deleted: false },
        { id: crypto.randomUUID(), seq: 2, envelope: null, deleted: true },
      ],
      lastSeq: 2,
      hasMore: false,
    });
    expect(res.records).toHaveLength(2);
    expect(res.lastSeq).toBe(2);
    expect(res.hasMore).toBe(false);
  });
});

describe('domain contracts', () => {
  it('profile defaults validate', () => {
    expect(ProfileDataSchema.parse(PROFILE_DEFAULTS)).toEqual(PROFILE_DEFAULTS);
    expect(PROFILE_ID).toBe('00000000-0000-7000-8000-000000000001');
  });

  it('ProfileDataSchema carries a synced lastBackupAt', () => {
    const ok = (v: unknown) =>
      ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, lastBackupAt: v }).success;
    expect(ok('2026-12-15T08:00:00.000Z')).toBe(true);
    expect(ok(null)).toBe(true);
    expect(ok('ieri')).toBe(false);
    expect(
      ProfileDataSchema.parse({ ...PROFILE_DEFAULTS, lastBackupAt: '2026-12-15T08:00:00.000Z' })
        .lastBackupAt,
    ).toBe('2026-12-15T08:00:00.000Z');
  });

  it('ProfileDataSchema enforces bounds and enums', () => {
    expect(
      ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, therapistName: 'a'.repeat(121) }).success,
    ).toBe(false);
    expect(
      ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, practiceName: 'a'.repeat(121) }).success,
    ).toBe(false);
    expect(ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, autoLockMin: 3 }).success).toBe(
      false,
    );
    expect(ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, theme: 'blue' }).success).toBe(false);
    expect(
      ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, defaultDurationMin: 9 }).success,
    ).toBe(false);
    expect(
      ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, defaultDurationMin: 241 }).success,
    ).toBe(false);
    expect(ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, defaultFee: -1 }).success).toBe(
      false,
    );
    expect(ProfileDataSchema.safeParse({ ...PROFILE_DEFAULTS, defaultFee: 100001 }).success).toBe(
      false,
    );
  });

  it('record domain types and LONG_TEXT_FIELDS work as specified', () => {
    const kind: EntityKind = 'profile';
    expect(LONG_TEXT_FIELDS[kind]).toEqual([]);

    const conflict: ConflictEntry = {
      field: 'therapistName',
      value: 'Dr. Popescu',
      hlc: '2026-12-13T00:00:00.000Z-0000-node1',
      detectedAt: 1700000000000,
    };
    expect(ConflictEntrySchema.parse(conflict)).toEqual(conflict);

    const record: RecordPayload<ProfileData> = {
      kind: 'profile',
      id: PROFILE_ID,
      data: PROFILE_DEFAULTS,
      fields: { therapistName: '2026-12-13T00:00:00.000Z-0000-node1' },
      conflicts: [conflict],
      deletedHlc: null,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    const ProfileRecordSchema = createRecordPayloadSchema(ProfileDataSchema);
    expect(ProfileRecordSchema.parse(record)).toEqual(record);
  });
});

describe('legal documents contract', () => {
  it('names the version in force as a date and accepts it in the terms body', () => {
    expect(LEGAL_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(AcceptTermsBody.parse({ version: LEGAL_VERSION })).toEqual({ version: LEGAL_VERSION });
    expect(AcceptTermsBody.safeParse({ version: '' }).success).toBe(false);
    expect(AcceptTermsBody.safeParse({ version: 'v'.repeat(33) }).success).toBe(false);
    expect(AcceptTermsBody.safeParse({}).success).toBe(false);
  });

  it('requires the accepted version at registration and reports it in /me', () => {
    const userId = crypto.randomUUID();
    const register = {
      userId,
      email: 'a@b.ro',
      authKey: b32,
      kdfSalt: b16,
      kdfParams: KDF_DEFAULT,
      wrappedDekPassword: validEnvelope,
      dekProof: b32,
    };
    expect(RegisterBody.safeParse(register).success).toBe(false);
    expect(RegisterBody.safeParse({ ...register, termsVersion: LEGAL_VERSION }).success).toBe(true);

    const me = {
      userId,
      email: 'ana@example.com',
      stage: 'full',
      emailVerified: true,
      totpEnabled: true,
      recoverySet: true,
      kdfSalt: b16,
      kdfParams: KDF_DEFAULT,
      pendingTotpReset: null,
    };
    expect(MeResponse.safeParse(me).success).toBe(false);
    expect(MeResponse.parse({ ...me, termsVersion: null }).termsVersion).toBeNull();
    expect(MeResponse.parse({ ...me, termsVersion: LEGAL_VERSION }).termsVersion).toBe(
      LEGAL_VERSION,
    );
  });
});
