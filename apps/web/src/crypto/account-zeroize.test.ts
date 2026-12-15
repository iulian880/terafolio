import { afterEach, expect, it, vi } from 'vitest';
import * as dek from './dek.js';
import * as kdf from './kdf.js';
import { createAccountKeys, rewrapForPassword } from './account.js';

const PARAMS = { alg: 'argon2id', m: 8, t: 1, p: 1 } as const;

afterEach(() => vi.restoreAllMocks());

function captureKeys() {
  const seen: { authKey?: Uint8Array; dekRaw?: Uint8Array } = {};
  const realKeys = kdf.passwordKeys;
  vi.spyOn(kdf, 'passwordKeys').mockImplementation(async (...args) => {
    const keys = await realKeys(...args);
    seen.authKey = keys.authKey;
    return keys;
  });
  const realGen = dek.generateDek;
  vi.spyOn(dek, 'generateDek').mockImplementation(() => (seen.dekRaw = realGen()));
  vi.spyOn(dek, 'wrapDek').mockRejectedValue(new Error('wrap failed'));
  return seen;
}

it('createAccountKeys zeroes authKey and dekRaw when it fails midway', async () => {
  const seen = captureKeys();
  await expect(createAccountKeys('a-long-password-1', PARAMS)).rejects.toThrow('wrap failed');
  expect(seen.authKey?.every((b) => b === 0)).toBe(true);
  expect(seen.dekRaw?.every((b) => b === 0)).toBe(true);
});

it('rewrapForPassword zeroes the new authKey when it fails midway', async () => {
  const seen = captureKeys();
  const raw = crypto.getRandomValues(new Uint8Array(32));
  await expect(rewrapForPassword('u1', raw, 'a-long-password-1', PARAMS)).rejects.toThrow(
    'wrap failed',
  );
  expect(seen.authKey?.every((b) => b === 0)).toBe(true);
});
