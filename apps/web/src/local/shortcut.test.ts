import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { b64u, uuid7 } from '@terafolio/shared';
import { api } from '../api/client';
import { vault } from './vault';
import { localDb, wipeLocal } from './db';
import { skipPin, unlockDevice } from './shortcut';
import { hasPin, setPin } from './pin';

const userId = uuid7();
const binding = () => ({ userId, salt: b64u.encode(crypto.getRandomValues(new Uint8Array(32))) });

beforeEach(async () => {
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await vault.lock();
  await wipeLocal();
});
it('requires both the current session contribution and the correct local account', async () => {
  const proof = await vault.dekProof();
  const first = binding();
  const call = vi.spyOn(api, 'post').mockResolvedValue(first);
  await setPin('3412');
  await skipPin();
  expect(await hasPin()).toBe(false);
  const row = await localDb.shortcut.get(userId);
  expect(row?.key.extractable).toBe(false);
  expect(JSON.stringify(row)).not.toContain(first.salt);
  await vault.lock();
  expect(await unlockDevice(uuid7())).toBe(false);
  call.mockResolvedValueOnce(binding());
  expect(await unlockDevice(userId)).toBe(false);
  expect(vault.isUnlocked()).toBe(false);
  expect(await unlockDevice(userId)).toBe(true);
  expect(await vault.dekProof()).toEqual(proof);
  await setPin('1234');
  await vault.lock();
  expect(await unlockDevice(userId)).toBe(false);
  expect(await localDb.shortcut.count()).toBe(0);
});
it('keeps the existing PIN if the shortcut cannot be created, and clears the shortcut on a wipe', async () => {
  const call = vi.spyOn(api, 'post').mockRejectedValueOnce(Error('offline'));
  await setPin('3412');
  await expect(skipPin()).rejects.toThrow('offline');
  expect(await hasPin()).toBe(true);
  call.mockResolvedValue(binding());
  await skipPin();
  await vault.lock();
  await wipeLocal();
  expect(await unlockDevice(userId)).toBe(false);
});
