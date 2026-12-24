import { z } from 'zod';
import { utf8 } from './bytes.js';

export const KdfParamsSchema = z.object({
  alg: z.literal('argon2id'),
  // Upper bounds stop a hostile server or backup file from making the client
  // derive with absurd cost (m is in KiB: 1_048_576 = 1 GiB).
  m: z.number().int().min(1).max(1_048_576),
  t: z.number().int().min(1).max(10),
  p: z.number().int().min(1).max(4),
});

export type KdfParams = z.infer<typeof KdfParamsSchema>;

export const KDF_DEFAULT = {
  alg: 'argon2id',
  m: 65536,
  t: 3,
  p: 1,
} as const satisfies KdfParams;

export const PIN_KDF = {
  alg: 'argon2id',
  m: 32768,
  t: 2,
  p: 1,
} as const satisfies KdfParams;

// These labels, and the ones in the functions below, are part of every key and ciphertext. Changing
// one locks people out of their accounts, so they kept the old prefix (docs/redenumire-terafolio.md).
export const HKDF_INFO = {
  auth: 'dc/v1/auth',
  kek: 'dc/v1/kek',
  recovery: 'dc/v1/recovery',
  pin: 'dc/v1/pin',
  dekProof: 'dc/v1/dek-proof',
} as const;

export const KEY_VERSION = 1;

export type WrapKind = 'password' | 'recovery' | 'pin' | 'device';

export function aadWrap(userId: string, kind: WrapKind, keyVersion: number = KEY_VERSION): string {
  return `dc/v1|${userId}|wrap|${kind}|${keyVersion}`;
}

export function aadRecord(
  userId: string,
  recordId: string,
  keyVersion: number = KEY_VERSION,
): string {
  return `dc/v1|${userId}|rec|${recordId}|${keyVersion}`;
}

export function aadBlob(userId: string, blobId: string): Uint8Array {
  return utf8(`dc:v1:blob:${userId}:${blobId}`);
}
