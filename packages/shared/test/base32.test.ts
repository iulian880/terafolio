import { describe, expect, it } from 'vitest';
import { crockford, InvalidCodeError } from '../src/index.js';

describe('crockford', () => {
  it('crockford roundtrips 20 bytes into 32 chars', () => {
    const b = crypto.getRandomValues(new Uint8Array(20));
    const s = crockford.encode(b);
    expect(s).toMatch(/^[0-9A-HJKMNP-TV-Z]{32}$/);
    expect(crockford.decode(s)).toEqual(b);
  });

  it('crockford.decode normalizes case, dashes, spaces and I/L/O', () => {
    const s = crockford.encode(new Uint8Array([1, 2, 3, 4, 5]));
    expect(s).toHaveLength(8);
    const chunks =
      s
        .toLowerCase()
        .replace(/1/g, 'l')
        .replace(/0/g, 'o')
        .match(/.{1,4}/g) ?? [];
    const messy = chunks.join('- ');
    expect(crockford.decode(messy)).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
  });

  it('crockford.decode maps uppercase and lowercase I, L, O', () => {
    const expected = crockford.decode('0110');
    expect(crockford.decode('OiLo')).toEqual(expected);
    expect(crockford.decode('oIlO')).toEqual(expected);
  });

  it('crockford.decode throws InvalidCodeError on U', () => {
    expect(() => crockford.decode('UUUU')).toThrow(InvalidCodeError);
    expect(() => crockford.decode('uuuu')).toThrow(InvalidCodeError);
    expect(() => crockford.decode('AB$C')).toThrow(InvalidCodeError);
    expect(new InvalidCodeError()).toBeInstanceOf(Error);
    expect(new InvalidCodeError().name).toBe('InvalidCodeError');
  });

  it('crockford handles empty input cleanly', () => {
    expect(crockford.encode(new Uint8Array(0))).toBe('');
    expect(crockford.decode('')).toEqual(new Uint8Array(0));
    expect(crockford.decode(' - - ')).toEqual(new Uint8Array(0));
  });

  it('crockford roundtrips arbitrary byte lengths 0..32', () => {
    for (let len = 0; len <= 32; len++) {
      const b = crypto.getRandomValues(new Uint8Array(len));
      const encoded = crockford.encode(b);
      if (len > 0) {
        expect(encoded).toMatch(/^[0-9A-HJKMNP-TV-Z]+$/);
      }
      expect(crockford.decode(encoded)).toEqual(b);
    }
  });
});
