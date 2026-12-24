import { hkdfSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  B64u16,
  B64u32,
  EnvelopeSchema,
  HKDF_INFO,
  InvalidCodeError,
  KEY_VERSION,
  RecoveryCodeSchema,
  aadRecord,
  aadWrap,
  b64u,
  utf8,
  type Envelope,
  type KdfParams,
} from '@terafolio/shared';
import { deriveMasterKey, hkdf, passwordKeys } from './kdf.js';
import { DecryptError, open, seal } from './aead.js';
import { dekProof, generateDek, importDek, unwrapDek, wrapDek } from './dek.js';
import { generateRecoveryCode, parseRecoveryCode, recoveryKek } from './recovery.js';
import { isValidPin, pinKek } from './pin.js';
import { createAccountKeys, newRecoveryBundle, rewrapForPassword } from './account.js';

const KDF_TEST: KdfParams = { alg: 'argon2id', m: 1024, t: 1, p: 1 };

describe('kdf', () => {
  it('hkdf matches node:crypto hkdfSync oracle', async () => {
    const ikm = new Uint8Array(32).fill(7);
    const expected = new Uint8Array(hkdfSync('sha256', ikm, new Uint8Array(0), 'dc/v1/auth', 32));
    expect(await hkdf(ikm, HKDF_INFO.auth)).toEqual(expected);
  });

  it('hkdf with explicit salt matches node:crypto hkdfSync oracle', async () => {
    const ikm = new Uint8Array(20).fill(9);
    const salt = new Uint8Array(16).fill(3);
    const expected = new Uint8Array(hkdfSync('sha256', ikm, salt, HKDF_INFO.recovery, 32));
    expect(await hkdf(ikm, HKDF_INFO.recovery, salt)).toEqual(expected);
  });

  it('deriveMasterKey returns deterministic 32 bytes for same inputs and differs for different inputs', async () => {
    const salt1 = new Uint8Array(16).fill(1);
    const salt2 = new Uint8Array(16).fill(2);

    const k1 = await deriveMasterKey('parola-test-lungă', salt1, KDF_TEST);
    const k1Again = await deriveMasterKey('parola-test-lungă', salt1, KDF_TEST);
    const k2 = await deriveMasterKey('parola-test-lungă', salt2, KDF_TEST);
    const k3 = await deriveMasterKey('altă-parolă-lungă', salt1, KDF_TEST);

    expect(k1).toBeInstanceOf(Uint8Array);
    expect(k1.length).toBe(32);
    expect(k1).toEqual(k1Again);
    expect(k1).not.toEqual(k2);
    expect(k1).not.toEqual(k3);
  });

  it('passwordKeys produces 32-byte authKey and non-extractable AES-GCM kek', async () => {
    const salt = new Uint8Array(16).fill(4);
    const { authKey, kek } = await passwordKeys('parolă-securizată', salt, KDF_TEST);

    expect(authKey).toBeInstanceOf(Uint8Array);
    expect(authKey.length).toBe(32);
    expect(kek.extractable).toBe(false);
    expect(kek.algorithm.name).toBe('AES-GCM');
  });
});

describe('aead', () => {
  it('seal and open round-trip plaintext including empty payload', async () => {
    const k = await importDek(generateDek());
    const aad = aadRecord('user-1', 'rec-1');

    const msg = utf8('Notă clinică cu diacritice: șțȘȚăîâ');
    const env = await seal(k, msg, aad);
    expect(env.v).toBe(KEY_VERSION);
    expect(b64u.decode(env.iv).length).toBe(12);
    expect(await open(k, env, aad)).toEqual(msg);

    const emptyEnv = await seal(k, new Uint8Array(0), aad);
    expect(await open(k, emptyEnv, aad)).toEqual(new Uint8Array(0));
  });

  it('open rejects wrong AAD and tampered ct', async () => {
    const k = await importDek(generateDek());
    const env = await seal(k, utf8('secret'), aadRecord('u', 'r1'));
    await expect(open(k, env, aadRecord('u', 'r2'))).rejects.toBeInstanceOf(DecryptError);
    // The tail must actually change: a ciphertext that already ends in 'AA' is not tampered.
    const tail = env.ct.endsWith('AA') ? 'BA' : 'AA';
    await expect(
      open(k, { ...env, ct: env.ct.slice(0, -2) + tail }, aadRecord('u', 'r1')),
    ).rejects.toBeInstanceOf(DecryptError);
  });

  it('open rejects wrong version, malformed base64url, wrong IV length, and wrong key with generic DecryptError', async () => {
    const k1 = await importDek(generateDek());
    const k2 = await importDek(generateDek());
    const aad = aadRecord('u', 'r1');
    const env = await seal(k1, utf8('secret'), aad);

    const wrongKeyErr = await open(k2, env, aad).catch((e: unknown) => e);
    expect(wrongKeyErr).toBeInstanceOf(DecryptError);
    expect((wrongKeyErr as Error).message).toBe('Decryption failed');

    const wrongVersion = { ...env, v: 2 } as unknown as Envelope;
    await expect(open(k1, wrongVersion, aad)).rejects.toBeInstanceOf(DecryptError);

    const badIvLen: Envelope = { ...env, iv: b64u.encode(new Uint8Array(8)) };
    await expect(open(k1, badIvLen, aad)).rejects.toBeInstanceOf(DecryptError);

    const badB64: Envelope = { ...env, ct: '!!!not-base64url!!!' };
    await expect(open(k1, badB64, aad)).rejects.toBeInstanceOf(DecryptError);
  });

  it('two seals of same plaintext use different IVs', async () => {
    const k = await importDek(generateDek());
    const aad = aadRecord('u', 'r1');
    const pt = utf8('același conținut');
    const env1 = await seal(k, pt, aad);
    const env2 = await seal(k, pt, aad);

    expect(env1.iv).not.toBe(env2.iv);
    expect(env1.ct).not.toBe(env2.ct);
  });
});

describe('dek', () => {
  it('generateDek returns 32 random bytes and importDek creates non-extractable key', async () => {
    const d1 = generateDek();
    const d2 = generateDek();
    expect(d1.length).toBe(32);
    expect(d2.length).toBe(32);
    expect(d1).not.toEqual(d2);

    const key = await importDek(d1);
    expect(key.extractable).toBe(false);
    expect(key.algorithm.name).toBe('AES-GCM');
  });

  it('wrapDek / unwrapDek round-trip and dekProof matches hkdf oracle', async () => {
    const dekRaw = generateDek();
    const kek = await importDek(generateDek());
    const aad = aadWrap('user-42', 'password');

    const wrapped = await wrapDek(kek, dekRaw, aad);
    expect(EnvelopeSchema.safeParse(wrapped).success).toBe(true);
    expect(await unwrapDek(kek, wrapped, aad)).toEqual(dekRaw);

    const proof = await dekProof(dekRaw);
    const expectedProof = new Uint8Array(
      hkdfSync('sha256', dekRaw, new Uint8Array(0), HKDF_INFO.dekProof, 32),
    );
    expect(proof).toEqual(expectedProof);

    // Non-32-byte plaintext wrapped under the same key is rejected by unwrapDek
    const badEnv = await seal(kek, new Uint8Array(16), aad);
    await expect(unwrapDek(kek, badEnv, aad)).rejects.toBeInstanceOf(DecryptError);

    await expect(importDek(new Uint8Array(16))).rejects.toBeInstanceOf(RangeError);
    await expect(wrapDek(kek, new Uint8Array(16), aad)).rejects.toBeInstanceOf(RangeError);
  });
});

describe('account', () => {
  it('createAccountKeys returns valid materials and unwrappable DEK', async () => {
    const acc = await createAccountKeys('parolă-inițială-sigură', KDF_TEST);
    expect(acc.userId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(acc.kdfSalt.length).toBe(16);
    expect(B64u16.safeParse(b64u.encode(acc.kdfSalt)).success).toBe(true);
    expect(acc.kdfParams).toEqual(KDF_TEST);
    expect(acc.authKey.length).toBe(32);
    expect(B64u32.safeParse(b64u.encode(acc.authKey)).success).toBe(true);
    expect(acc.dekRaw.length).toBe(32);
    expect(acc.dekProof).toEqual(await dekProof(acc.dekRaw));
    expect(B64u32.safeParse(b64u.encode(acc.dekProof)).success).toBe(true);
    expect(EnvelopeSchema.safeParse(acc.wrappedDekPassword).success).toBe(true);

    const { authKey, kek } = await passwordKeys(
      'parolă-inițială-sigură',
      acc.kdfSalt,
      acc.kdfParams,
    );
    expect(authKey).toEqual(acc.authKey);
    expect(await unwrapDek(kek, acc.wrappedDekPassword, aadWrap(acc.userId, 'password'))).toEqual(
      acc.dekRaw,
    );
  });

  it('password change rewraps without changing DEK', async () => {
    const acc = await createAccountKeys('parola veche lungă', KDF_TEST);
    const re = await rewrapForPassword(acc.userId, acc.dekRaw, 'parolă nouă și lungă', KDF_TEST);
    const { kek } = await passwordKeys('parolă nouă și lungă', re.kdfSalt, re.kdfParams);
    expect(await unwrapDek(kek, re.wrappedDekPassword, aadWrap(acc.userId, 'password'))).toEqual(
      acc.dekRaw,
    );
  });
});

describe('recovery', () => {
  it('recovery code display is 8x4 Crockford and parses back (lowercase, spaces)', () => {
    const { raw, display } = generateRecoveryCode();
    expect(raw.length).toBe(20);
    expect(display).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(parseRecoveryCode(display.toLowerCase().replace(/-/g, ' '))).toEqual(raw);
  });

  it('parseRecoveryCode rejects invalid lengths and characters with InvalidCodeError', () => {
    expect(() => parseRecoveryCode('')).toThrow(InvalidCodeError);
    expect(() => parseRecoveryCode('0123-4567')).toThrow(InvalidCodeError);
    const { display } = generateRecoveryCode();
    // 33 valid Crockford characters (extra char would still decode to 20 bytes if unchecked)
    expect(() => parseRecoveryCode(display + '0')).toThrow(InvalidCodeError);
    // Invalid character 'U' is excluded from Crockford alphabet
    expect(() => parseRecoveryCode('U' + display.slice(1))).toThrow(InvalidCodeError);
  });

  it('recovery bundle unwraps with parsed code', async () => {
    const userId = crypto.randomUUID();
    const dekRaw = generateDek();
    const bundle = await newRecoveryBundle(userId, dekRaw);

    expect(bundle.recoverySalt.length).toBe(16);
    expect(B64u16.safeParse(b64u.encode(bundle.recoverySalt)).success).toBe(true);
    expect(RecoveryCodeSchema.safeParse(bundle.display).success).toBe(true);
    expect(EnvelopeSchema.safeParse(bundle.wrappedDekRecovery).success).toBe(true);
    const parsed = parseRecoveryCode(bundle.display);
    const kek = await recoveryKek(parsed, bundle.recoverySalt);
    expect(kek.extractable).toBe(false);
    expect(await unwrapDek(kek, bundle.wrappedDekRecovery, aadWrap(userId, 'recovery'))).toEqual(
      dekRaw,
    );

    const wrongKek = await recoveryKek(generateRecoveryCode().raw, bundle.recoverySalt);
    await expect(
      unwrapDek(wrongKek, bundle.wrappedDekRecovery, aadWrap(userId, 'recovery')),
    ).rejects.toBeInstanceOf(DecryptError);
  });
});

describe('pin', () => {
  it('pin kek depends on deviceSecret', async () => {
    const userId = crypto.randomUUID();
    const dekRaw = generateDek();
    const pinSalt = crypto.getRandomValues(new Uint8Array(16));
    const deviceSecretA = crypto.getRandomValues(new Uint8Array(32));
    const deviceSecretB = crypto.getRandomValues(new Uint8Array(32));

    const kekA = await pinKek('2580', pinSalt, deviceSecretA, KDF_TEST);
    expect(kekA.extractable).toBe(false);
    const wrapped = await wrapDek(kekA, dekRaw, aadWrap(userId, 'pin'));
    expect(await unwrapDek(kekA, wrapped, aadWrap(userId, 'pin'))).toEqual(dekRaw);

    const kekB = await pinKek('2580', pinSalt, deviceSecretB, KDF_TEST);
    await expect(unwrapDek(kekB, wrapped, aadWrap(userId, 'pin'))).rejects.toBeInstanceOf(
      DecryptError,
    );

    const kekWrongPin = await pinKek('9999', pinSalt, deviceSecretA, KDF_TEST);
    await expect(unwrapDek(kekWrongPin, wrapped, aadWrap(userId, 'pin'))).rejects.toBeInstanceOf(
      DecryptError,
    );
  });

  it('isValidPin', () => {
    expect(isValidPin('')).toBe(false);
    expect(isValidPin('123')).toBe(false);
    expect(isValidPin('1234')).toBe(true);
    expect(isValidPin('123456789012')).toBe(true);
    expect(isValidPin('1234567890123')).toBe(false);
    expect(isValidPin('12a4')).toBe(false);
  });

  it('pinKek rejects invalid PIN format', async () => {
    const pinSalt = crypto.getRandomValues(new Uint8Array(16));
    const deviceSecret = crypto.getRandomValues(new Uint8Array(32));
    await expect(pinKek('12', pinSalt, deviceSecret, KDF_TEST)).rejects.toBeInstanceOf(RangeError);
    await expect(pinKek('abcd', pinSalt, deviceSecret, KDF_TEST)).rejects.toBeInstanceOf(
      RangeError,
    );
  });
});
