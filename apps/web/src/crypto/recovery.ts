import { HKDF_INFO, InvalidCodeError, crockford } from '@terafolio/shared';
import { hkdf } from './kdf.js';

const RECOVERY_BYTES = 20;
const RECOVERY_CHARS = 32;

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

export function generateRecoveryCode(): { raw: Uint8Array; display: string } {
  const raw = crypto.getRandomValues(new Uint8Array(RECOVERY_BYTES));
  const encoded = crockford.encode(raw);
  const groups = encoded.match(/.{1,4}/g) ?? [];
  return { raw, display: groups.join('-') };
}

export function parseRecoveryCode(input: string): Uint8Array {
  const normalized = input.replace(/[\s-]+/g, '');
  const raw = crockford.decode(input);
  if (normalized.length !== RECOVERY_CHARS || raw.length !== RECOVERY_BYTES) {
    throw new InvalidCodeError('Codul de recuperare trebuie să aibă 20 de octeți');
  }
  return raw;
}

export async function recoveryKek(raw: Uint8Array, salt: Uint8Array): Promise<CryptoKey> {
  const kekRaw = await hkdf(raw, HKDF_INFO.recovery, salt);
  try {
    return await crypto.subtle.importKey(
      'raw',
      toBufferSource(kekRaw),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    kekRaw.fill(0);
  }
}
