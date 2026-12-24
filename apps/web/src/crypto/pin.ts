import { HKDF_INFO, PIN_KDF, concatBytes, type KdfParams } from '@terafolio/shared';
import { deriveMasterKey, hkdf } from './kdf.js';

const PIN_RE = /^\d{4,12}$/;

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

export function isValidPin(pin: string): boolean {
  return PIN_RE.test(pin);
}

export async function pinKek(
  pin: string,
  pinSalt: Uint8Array,
  deviceSecret: Uint8Array,
  params: KdfParams = PIN_KDF,
): Promise<CryptoKey> {
  if (!isValidPin(pin)) {
    throw new RangeError('PIN invalid');
  }
  const pinHash = await deriveMasterKey(pin, pinSalt, params);
  let pinIkm: Uint8Array | undefined;
  let kekRaw: Uint8Array | undefined;
  try {
    pinIkm = concatBytes(pinHash, deviceSecret);
    kekRaw = await hkdf(pinIkm, HKDF_INFO.pin);
    return await crypto.subtle.importKey(
      'raw',
      toBufferSource(kekRaw),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    pinHash.fill(0);
    pinIkm?.fill(0);
    kekRaw?.fill(0);
  }
}
