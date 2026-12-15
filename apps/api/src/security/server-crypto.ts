import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import { isIP } from 'node:net';
import { b64u } from '@dc/shared';

const AES_KEY_LEN = 32;
const GCM_IV_LEN = 12;
const GCM_TAG_LEN = 16;

export function normalizeEmail(s: string): string {
  return s.trim().toLowerCase().normalize('NFC');
}

export function randomDigits(n: number): string {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError('Lungimea trebuie să fie un număr întreg nenegativ');
  }
  let out = '';
  for (let i = 0; i < n; i++) {
    out += String(randomInt(0, 10));
  }
  return out;
}

export function randomToken(bytes = 32): string {
  if (!Number.isInteger(bytes) || bytes < 1) {
    throw new RangeError('Numărul de octeți trebuie să fie un întreg pozitiv');
  }
  return b64u.encode(randomBytes(bytes));
}

export function sha256(data: Uint8Array | string): Buffer {
  const hash = createHash('sha256');
  if (typeof data === 'string') {
    hash.update(data, 'utf8');
  } else {
    hash.update(data);
  }
  return hash.digest();
}

export function hmac(key: Uint8Array, data: Uint8Array | string): Buffer {
  const mac = createHmac('sha256', key);
  if (typeof data === 'string') {
    mac.update(data, 'utf8');
  } else {
    mac.update(data);
  }
  return mac.digest();
}

/** AAD for a TOTP secret (pending or active): binds the ciphertext to its user. */
export function totpAad(userId: string): string {
  return `totp:${userId}:secret`;
}

export function sealServer(key: Uint8Array, plaintext: Uint8Array, aad?: string): Buffer {
  if (key.byteLength !== AES_KEY_LEN) {
    throw new Error('Cheia AES-256-GCM trebuie să aibă exact 32 de octeți');
  }
  const iv = randomBytes(GCM_IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  if (aad !== undefined) cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, ct, tag]);
}

export function openServer(key: Uint8Array, sealed: Uint8Array, aad?: string): Buffer {
  if (key.byteLength !== AES_KEY_LEN) {
    throw new Error('Cheia AES-256-GCM trebuie să aibă exact 32 de octeți');
  }
  if (sealed.byteLength < GCM_IV_LEN + GCM_TAG_LEN) {
    throw new Error('Datele criptate sunt trunchiate');
  }
  const iv = sealed.subarray(0, GCM_IV_LEN);
  const tag = sealed.subarray(sealed.byteLength - GCM_TAG_LEN);
  const ct = sealed.subarray(GCM_IV_LEN, sealed.byteLength - GCM_TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  if (aad !== undefined) decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]);
}

/**
 * Opens a value sealed with `aad`, or — for rows written before AAD was
 * introduced — without any AAD. `legacy: true` tells the caller to re-seal.
 */
export function openServerCompat(
  key: Uint8Array,
  sealed: Uint8Array,
  aad: string,
): { plaintext: Buffer; legacy: boolean } {
  try {
    return { plaintext: openServer(key, sealed, aad), legacy: false };
  } catch (err) {
    try {
      return { plaintext: openServer(key, sealed), legacy: true };
    } catch {
      throw err;
    }
  }
}

function expandIpv6(ip: string): number[] | null {
  const halves = ip.split('::');
  if (halves.length > 2) {
    return null;
  }

  const parsePart = (part: string): number[] | null => {
    if (!part) {
      return [];
    }
    const tokens = part.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i] ?? '';
      if (token.includes('.')) {
        if (i !== tokens.length - 1 || isIP(token) !== 4) {
          return null;
        }
        const octets = token.split('.').map(Number);
        if (octets.length !== 4) {
          return null;
        }
        out.push(((octets[0] ?? 0) << 8) | (octets[1] ?? 0));
        out.push(((octets[2] ?? 0) << 8) | (octets[3] ?? 0));
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) {
          return null;
        }
        out.push(Number.parseInt(token, 16));
      }
    }
    return out;
  };

  const left = parsePart(halves[0] ?? '');
  if (!left) {
    return null;
  }

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parsePart(halves[1] ?? '');
  if (!right) {
    return null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) {
    return null;
  }

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function ipTrunc(ip: string): string {
  const trimmed = ip.trim();
  if (!trimmed) {
    return '0.0.0.0';
  }

  const zoneIdx = trimmed.indexOf('%');
  const candidate = zoneIdx >= 0 ? trimmed.slice(0, zoneIdx) : trimmed;
  const kind = isIP(candidate);

  if (kind === 4) {
    const parts = candidate.split('.');
    return `${parts[0] ?? '0'}.${parts[1] ?? '0'}.${parts[2] ?? '0'}.0`;
  }

  if (kind === 6) {
    const hextets = expandIpv6(candidate);
    if (!hextets) {
      return '0.0.0.0';
    }

    const isIpv4Mapped =
      hextets[0] === 0 &&
      hextets[1] === 0 &&
      hextets[2] === 0 &&
      hextets[3] === 0 &&
      hextets[4] === 0 &&
      hextets[5] === 0xffff;

    if (isIpv4Mapped) {
      const hi = hextets[6] ?? 0;
      const lo = hextets[7] ?? 0;
      const a = (hi >> 8) & 0xff;
      const b = hi & 0xff;
      const c = (lo >> 8) & 0xff;
      return `${a}.${b}.${c}.0`;
    }

    const h0 = (hextets[0] ?? 0).toString(16);
    const h1 = (hextets[1] ?? 0).toString(16);
    const h2 = (hextets[2] ?? 0).toString(16);
    return `${h0}:${h1}:${h2}::`;
  }

  return '0.0.0.0';
}

export function timingSafeEq(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) {
    return false;
  }
  if (a.byteLength === 0) {
    return true;
  }
  return timingSafeEqual(a, b);
}
