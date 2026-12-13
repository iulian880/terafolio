import { describe, expect, it } from 'vitest';
import { b64u, concatBytes, utf8 } from '../src/index.js';

describe('b64u', () => {
  it('b64u roundtrips arbitrary bytes without padding', () => {
    const b = new Uint8Array([0, 255, 62, 63, 1]);
    expect(b64u.encode(b)).not.toMatch(/[=+/]/);
    expect(b64u.decode(b64u.encode(b))).toEqual(b);
  });

  it('b64u.decode rejects invalid characters', () => {
    expect(() => b64u.decode('ab$c')).toThrow(TypeError);
    expect(() => b64u.decode('ab+c')).toThrow(TypeError);
    expect(() => b64u.decode('ab/c')).toThrow(TypeError);
    expect(() => b64u.decode('abcd=')).toThrow(TypeError);
    expect(() => b64u.decode('ab cd')).toThrow(TypeError);
  });

  it('b64u.decode rejects invalid base64url lengths (len % 4 === 1)', () => {
    expect(() => b64u.decode('a')).toThrow(TypeError);
    expect(() => b64u.decode('abcde')).toThrow(TypeError);
  });

  it('b64u handles empty input cleanly', () => {
    expect(b64u.encode(new Uint8Array(0))).toBe('');
    expect(b64u.decode('')).toEqual(new Uint8Array(0));
  });

  it('b64u roundtrips all lengths 0..64', () => {
    for (let len = 0; len <= 64; len++) {
      const bytes = crypto.getRandomValues(new Uint8Array(len));
      const encoded = b64u.encode(bytes);
      expect(encoded).not.toMatch(/[=+/]/);
      expect(b64u.decode(encoded)).toEqual(bytes);
    }
  });
});

describe('utf8', () => {
  it('encodes ASCII and Romanian comma-below diacritics', () => {
    expect(utf8('')).toEqual(new Uint8Array(0));
    expect(utf8('abc')).toEqual(new Uint8Array([97, 98, 99]));
    // ș = U+0219 (0xC8 0x99), ț = U+021B (0xC8 0x9B)
    expect(utf8('șț')).toEqual(new Uint8Array([0xc8, 0x99, 0xc8, 0x9b]));
  });
});

describe('concatBytes', () => {
  it('concatenates zero, one, or multiple Uint8Arrays without mutating inputs', () => {
    expect(concatBytes()).toEqual(new Uint8Array(0));

    const a = new Uint8Array([1, 2]);
    const b = new Uint8Array(0);
    const c = new Uint8Array([3, 4, 5]);
    const out = concatBytes(a, b, c);

    expect(out).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    out[0] = 99;
    expect(a[0]).toBe(1);
  });
});
