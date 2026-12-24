import { argon2id } from 'hash-wasm';
import { HKDF_INFO, KDF_DEFAULT, utf8, type KdfParams } from '@terafolio/shared';

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

export async function deriveMasterKey(
  password: string,
  salt: Uint8Array,
  params: KdfParams = KDF_DEFAULT,
): Promise<Uint8Array> {
  return argon2id({
    password,
    salt,
    memorySize: params.m,
    iterations: params.t,
    parallelism: params.p,
    hashLength: 32,
    outputType: 'binary',
  });
}

export async function hkdf(
  ikm: Uint8Array,
  info: string,
  salt: Uint8Array = new Uint8Array(0),
): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey('raw', toBufferSource(ikm), 'HKDF', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toBufferSource(salt),
      info: toBufferSource(utf8(info)),
    },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

export async function passwordKeys(
  password: string,
  salt: Uint8Array,
  params: KdfParams = KDF_DEFAULT,
): Promise<{ authKey: Uint8Array; kek: CryptoKey }> {
  const masterKey = await deriveMasterKey(password, salt, params);
  let kekRaw: Uint8Array | undefined;
  try {
    const authKey = await hkdf(masterKey, HKDF_INFO.auth);
    kekRaw = await hkdf(masterKey, HKDF_INFO.kek);
    const kek = await crypto.subtle.importKey(
      'raw',
      toBufferSource(kekRaw),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
    return { authKey, kek };
  } finally {
    masterKey.fill(0);
    kekRaw?.fill(0);
  }
}
