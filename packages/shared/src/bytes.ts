const B64U_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const B64U_DECODE = new Int8Array(128).fill(-1);
for (let i = 0; i < B64U_ALPHABET.length; i++) {
  B64U_DECODE[B64U_ALPHABET.charCodeAt(i)] = i;
}

const textEncoder = new TextEncoder();

export const b64u = {
  encode(bytes: Uint8Array): string {
    if (bytes.length === 0) {
      return '';
    }

    let out = '';
    const fullTripletsEnd = bytes.length - (bytes.length % 3);

    for (let i = 0; i < fullTripletsEnd; i += 3) {
      const b0 = bytes[i] ?? 0;
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;

      out += B64U_ALPHABET.charAt(b0 >> 2);
      out += B64U_ALPHABET.charAt(((b0 & 0x03) << 4) | (b1 >> 4));
      out += B64U_ALPHABET.charAt(((b1 & 0x0f) << 2) | (b2 >> 6));
      out += B64U_ALPHABET.charAt(b2 & 0x3f);
    }

    const rem = bytes.length - fullTripletsEnd;
    if (rem === 1) {
      const b0 = bytes[fullTripletsEnd] ?? 0;
      out += B64U_ALPHABET.charAt(b0 >> 2);
      out += B64U_ALPHABET.charAt((b0 & 0x03) << 4);
    } else if (rem === 2) {
      const b0 = bytes[fullTripletsEnd] ?? 0;
      const b1 = bytes[fullTripletsEnd + 1] ?? 0;
      out += B64U_ALPHABET.charAt(b0 >> 2);
      out += B64U_ALPHABET.charAt(((b0 & 0x03) << 4) | (b1 >> 4));
      out += B64U_ALPHABET.charAt((b1 & 0x0f) << 2);
    }

    return out;
  },

  decode(s: string): Uint8Array {
    if (s.length === 0) {
      return new Uint8Array(0);
    }
    if (s.length % 4 === 1) {
      throw new TypeError('Invalid base64url length');
    }

    const values = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      const val = code < 128 ? (B64U_DECODE[code] ?? -1) : -1;
      if (val === -1) {
        throw new TypeError(`Invalid base64url character at index ${i}`);
      }
      values[i] = val;
    }

    const fullQuads = Math.floor(s.length / 4);
    const rem = s.length % 4;
    const outLen = fullQuads * 3 + (rem === 2 ? 1 : rem === 3 ? 2 : 0);
    const out = new Uint8Array(outLen);

    let inIdx = 0;
    let outIdx = 0;

    for (let q = 0; q < fullQuads; q++) {
      const v0 = values[inIdx++] ?? 0;
      const v1 = values[inIdx++] ?? 0;
      const v2 = values[inIdx++] ?? 0;
      const v3 = values[inIdx++] ?? 0;

      out[outIdx++] = (v0 << 2) | (v1 >> 4);
      out[outIdx++] = ((v1 & 0x0f) << 4) | (v2 >> 2);
      out[outIdx++] = ((v2 & 0x03) << 6) | v3;
    }

    if (rem === 2) {
      const v0 = values[inIdx] ?? 0;
      const v1 = values[inIdx + 1] ?? 0;
      out[outIdx] = (v0 << 2) | (v1 >> 4);
    } else if (rem === 3) {
      const v0 = values[inIdx] ?? 0;
      const v1 = values[inIdx + 1] ?? 0;
      const v2 = values[inIdx + 2] ?? 0;
      out[outIdx] = (v0 << 2) | (v1 >> 4);
      out[outIdx + 1] = ((v1 & 0x0f) << 4) | (v2 >> 2);
    }

    return out;
  },
};

export function utf8(s: string): Uint8Array {
  return textEncoder.encode(s);
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let totalLength = 0;
  for (const part of parts) {
    totalLength += part.length;
  }

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }

  return out;
}
