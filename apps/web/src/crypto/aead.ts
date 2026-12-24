import { KEY_VERSION, b64u, utf8, type Envelope } from '@terafolio/shared';

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

export class DecryptError extends Error {
  constructor(message = 'Decryption failed') {
    super(message);
    this.name = 'DecryptError';
  }
}

export async function seal(key: CryptoKey, plaintext: Uint8Array, aad: string): Promise<Envelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ctBuf = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: toBufferSource(utf8(aad)),
    },
    key,
    toBufferSource(plaintext),
  );
  return {
    v: KEY_VERSION,
    iv: b64u.encode(iv),
    ct: b64u.encode(new Uint8Array(ctBuf)),
  };
}

export async function open(key: CryptoKey, env: Envelope, aad: string): Promise<Uint8Array> {
  try {
    if (env.v !== KEY_VERSION) {
      throw new DecryptError('Decryption failed');
    }
    const iv = b64u.decode(env.iv);
    if (iv.length !== 12) {
      throw new DecryptError('Decryption failed');
    }
    const ct = b64u.decode(env.ct);
    if (ct.length === 0) {
      throw new DecryptError('Decryption failed');
    }
    const ptBuf = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toBufferSource(iv),
        additionalData: toBufferSource(utf8(aad)),
      },
      key,
      toBufferSource(ct),
    );
    return new Uint8Array(ptBuf);
  } catch {
    throw new DecryptError('Decryption failed');
  }
}
