const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const CROCKFORD_DECODE = new Int8Array(128).fill(-1);
for (let i = 0; i < CROCKFORD_ALPHABET.length; i++) {
  CROCKFORD_DECODE[CROCKFORD_ALPHABET.charCodeAt(i)] = i;
}
CROCKFORD_DECODE['I'.charCodeAt(0)] = 1;
CROCKFORD_DECODE['L'.charCodeAt(0)] = 1;
CROCKFORD_DECODE['O'.charCodeAt(0)] = 0;

export class InvalidCodeError extends Error {
  constructor(message = 'Cod invalid') {
    super(message);
    this.name = 'InvalidCodeError';
  }
}

export const crockford = {
  encode(bytes: Uint8Array): string {
    if (bytes.length === 0) {
      return '';
    }

    let bits = 0;
    let value = 0;
    let out = '';

    for (const byte of bytes) {
      value = (value << 8) | byte;
      bits += 8;

      while (bits >= 5) {
        bits -= 5;
        out += CROCKFORD_ALPHABET.charAt((value >>> bits) & 0x1f);
      }

      value &= (1 << bits) - 1;
    }

    if (bits > 0) {
      out += CROCKFORD_ALPHABET.charAt((value << (5 - bits)) & 0x1f);
    }

    return out;
  },

  decode(s: string): Uint8Array {
    const normalized = s.replace(/[\s-]+/g, '').toUpperCase();
    if (normalized.length === 0) {
      return new Uint8Array(0);
    }

    let bits = 0;
    let value = 0;
    const out: number[] = [];

    for (let i = 0; i < normalized.length; i++) {
      const code = normalized.charCodeAt(i);
      const digit = code < 128 ? (CROCKFORD_DECODE[code] ?? -1) : -1;
      if (digit === -1) {
        throw new InvalidCodeError(`Caracter invalid în cod: '${normalized.charAt(i)}'`);
      }

      value = (value << 5) | digit;
      bits += 5;

      if (bits >= 8) {
        bits -= 8;
        out.push((value >>> bits) & 0xff);
        value &= (1 << bits) - 1;
      }
    }

    return new Uint8Array(out);
  },
};
