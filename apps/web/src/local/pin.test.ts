import 'fake-indexeddb/auto';
import { beforeEach, afterEach, expect, it } from 'vitest';
import { vault } from './vault';
import { localDb, wipeLocal } from './db';
import { hasPin, setPin, unlockWithPin } from './pin';
const now = 12345678;
let proof: Uint8Array;
beforeEach(async () => {
  await vault.unlock({ userId: 'user', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  proof = await vault.dekProof();
  await localDb.meta.put({ key: 'userId', value: 'user' });
  await setPin('1234');
  await vault.lock();
});
afterEach(async () => {
  await vault.lock();
  await wipeLocal();
});
it('serializes tries, waits 30 seconds after five and erases the entire bundle after ten', async () => {
  await Promise.all(Array.from({ length: 5 }, () => unlockWithPin('0000', now)));
  expect(await unlockWithPin('1234', now + 1)).toEqual({ status: 'cooldown', retryInMs: 29999 });
  for (let i = 0; i < 4; i++)
    expect((await unlockWithPin('0000', now + 30000)).status).toBe('wrong');
  expect(await unlockWithPin('0000', now + 30000)).toEqual({ status: 'wiped' });
  expect(await hasPin()).toBe(false);
  expect(await localDb.device.count()).toBe(0);
});
it('resets failures and unlocks the same key', async () => {
  await unlockWithPin('0000', now);
  expect(await unlockWithPin('1234', now)).toEqual({ status: 'ok' });
  expect((await localDb.device.get('pin'))?.failures).toBe(0);
  expect(await vault.dekProof()).toEqual(proof);
});
it('never unlocks a PIN belonging to another local user', async () => {
  await localDb.meta.put({ key: 'userId', value: 'other' });
  expect((await unlockWithPin('1234', now)).status).toBe('wiped');
  expect(vault.isUnlocked()).toBe(false);
});
it('scopes hasPin to the requested userId', async () => {
  await wipeLocal();
  await vault.unlock({ userId: 'user-a', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await setPin('5678');
  await vault.lock();
  expect(await hasPin('user-a')).toBe(true);
  expect(await hasPin('user-b')).toBe(false);
});
it('rotates the device secret every time a PIN is set, even for the same user', async () => {
  const before = (await localDb.device.get('pin'))?.deviceSecret;
  expect(await unlockWithPin('1234', now)).toEqual({ status: 'ok' });
  await setPin('5678');
  const after = (await localDb.device.get('pin'))?.deviceSecret;
  expect(before).toBeDefined();
  expect(after).toBeDefined();
  expect(Array.from(after ?? [])).not.toEqual(Array.from(before ?? []));
  await vault.lock();
  expect(await unlockWithPin('5678', now)).toEqual({ status: 'ok' });
});
it('remembers how many digits the PIN has, and learns it for one set before it was stored', async () => {
  const digits = async () => (await localDb.device.get('pin'))?.digits;
  expect(await digits()).toBe(4);
  await localDb.device.update('pin', { digits: undefined });
  await unlockWithPin('000000', now);
  expect(await digits()).toBeUndefined();
  await unlockWithPin('1234', now);
  expect(await digits()).toBe(4);
});
