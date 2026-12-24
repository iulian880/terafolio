import { HKDF_INFO, type Envelope } from '@terafolio/shared';
import { DecryptError, open, seal } from './aead.js';
import { hkdf } from './kdf.js';

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

export function generateDek(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

export async function importDek(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.length !== 32) {
    throw new RangeError('DEK must be 32 bytes');
  }
  return crypto.subtle.importKey(
    'raw',
    toBufferSource(raw),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function wrapDek(kek: CryptoKey, dekRaw: Uint8Array, aad: string): Promise<Envelope> {
  if (dekRaw.length !== 32) {
    throw new RangeError('DEK must be 32 bytes');
  }
  return seal(kek, dekRaw, aad);
}

export async function unwrapDek(kek: CryptoKey, env: Envelope, aad: string): Promise<Uint8Array> {
  const dekRaw = await open(kek, env, aad);
  if (dekRaw.length !== 32) {
    dekRaw.fill(0);
    throw new DecryptError('Decryption failed');
  }
  return dekRaw;
}

export async function dekProof(dekRaw: Uint8Array): Promise<Uint8Array> {
  return hkdf(dekRaw, HKDF_INFO.dekProof);
}
