import { KDF_DEFAULT, aadWrap, type Envelope, type KdfParams } from '@terafolio/shared';
import { dekProof, generateDek, wrapDek } from './dek.js';
import { passwordKeys } from './kdf.js';
import { generateRecoveryCode, recoveryKek } from './recovery.js';

export async function createAccountKeys(
  password: string,
  params: KdfParams = KDF_DEFAULT,
): Promise<{
  userId: string;
  kdfSalt: Uint8Array;
  kdfParams: KdfParams;
  authKey: Uint8Array;
  dekRaw: Uint8Array;
  wrappedDekPassword: Envelope;
  dekProof: Uint8Array;
}> {
  const userId = crypto.randomUUID();
  const kdfSalt = crypto.getRandomValues(new Uint8Array(16));
  const kdfParams: KdfParams = { ...params };
  const { authKey, kek } = await passwordKeys(password, kdfSalt, kdfParams);
  const dekRaw = generateDek();
  let handedOver = false;
  try {
    const wrappedDekPassword = await wrapDek(kek, dekRaw, aadWrap(userId, 'password'));
    const proof = await dekProof(dekRaw);
    handedOver = true;
    return {
      userId,
      kdfSalt,
      kdfParams,
      authKey,
      dekRaw,
      wrappedDekPassword,
      dekProof: proof,
    };
  } finally {
    // On success the caller owns (and must zero) the keys; on any failure nobody else does.
    if (!handedOver) {
      authKey.fill(0);
      dekRaw.fill(0);
    }
  }
}

export async function newRecoveryBundle(
  userId: string,
  dekRaw: Uint8Array,
): Promise<{
  display: string;
  recoverySalt: Uint8Array;
  wrappedDekRecovery: Envelope;
}> {
  const { raw, display } = generateRecoveryCode();
  const recoverySalt = crypto.getRandomValues(new Uint8Array(16));
  try {
    const kek = await recoveryKek(raw, recoverySalt);
    const wrappedDekRecovery = await wrapDek(kek, dekRaw, aadWrap(userId, 'recovery'));
    return { display, recoverySalt, wrappedDekRecovery };
  } finally {
    raw.fill(0);
  }
}

export async function rewrapForPassword(
  userId: string,
  dekRaw: Uint8Array,
  newPassword: string,
  params: KdfParams = KDF_DEFAULT,
): Promise<{
  authKey: Uint8Array;
  kdfSalt: Uint8Array;
  kdfParams: KdfParams;
  wrappedDekPassword: Envelope;
}> {
  const kdfSalt = crypto.getRandomValues(new Uint8Array(16));
  const kdfParams: KdfParams = { ...params };
  const { authKey, kek } = await passwordKeys(newPassword, kdfSalt, kdfParams);
  let handedOver = false;
  try {
    const wrappedDekPassword = await wrapDek(kek, dekRaw, aadWrap(userId, 'password'));
    handedOver = true;
    return { authKey, kdfSalt, kdfParams, wrappedDekPassword };
  } finally {
    if (!handedOver) authKey.fill(0);
  }
}
