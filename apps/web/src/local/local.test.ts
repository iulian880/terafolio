import 'fake-indexeddb/auto';
import { it, expect, afterEach, beforeEach, vi } from 'vitest';
import { PROFILE_ID as id } from '@terafolio/shared';
import { createHlc } from './hlc';
import { localDb, wipeLocal } from './db';
import { vault } from './vault';
import { saveQueue, useSaveStatus, bindSaveEvents } from './save-queue';
import { useEntities, loadAll, selectProfile } from './entities';

let raw: Uint8Array;
beforeEach(async () => {
  raw = crypto.getRandomValues(new Uint8Array(32));
  await vault.unlock({ userId: 'alice', dekRaw: raw });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await vault.lock();
  await wipeLocal();
});
const edit = (therapistName = 'Ioana Pop') =>
  useEntities.getState().put('profile', id, { therapistName });
const row = () => localDb.records.get(id);
it('debounces edits and stores only ciphertext', async () => {
  edit('I');
  edit();
  await vi.advanceTimersByTimeAsync(399);
  expect(await row()).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  await saveQueue.flush();
  expect((await row())?.dirty).toBe(1);
  expect(JSON.stringify(await row())).not.toContain('Ioana');
  useEntities.getState().reset();
  await loadAll();
  expect(selectProfile(useEntities.getState()).therapistName).toBe('Ioana Pop');
});
it('flushes immediately on pagehide', async () => {
  const target = new EventTarget();
  const off = bindSaveEvents(target, target as Document);
  edit();
  target.dispatchEvent(new Event('pagehide'));
  await vi.waitFor(async () => expect(await row()).toBeDefined());
  off();
});
it('flushes, wipes all references and rejects decryption on lock', async () => {
  let internal!: Uint8Array;
  await vault.withDekRaw(async (b) => {
    internal = b;
  });
  edit();
  await vault.lock();
  expect(internal.every((x) => x === 0)).toBe(true);
  expect(useEntities.getState().records.size).toBe(0);
  const env = (await row())?.env;
  if (!env) throw Error();
  await expect(vault.decrypt(id, env)).rejects.toThrow();
});
it('refuses another record AAD and preserves the original base', async () => {
  edit();
  await saveQueue.flush();
  const env = (await row())?.env;
  if (!env) throw Error();
  await expect(vault.decrypt('other', env)).rejects.toThrow();
  await localDb.records.update(id, { seq: 5, dirty: 0 });
  edit('B');
  await saveQueue.flush();
  edit('C');
  await saveQueue.flush();
  expect(await row()).toMatchObject({ baseSeq: 5, baseEnv: env });
});
it('recovers from quota failure without replacing data', async () => {
  edit();
  await saveQueue.flush();
  const before = await row();
  vi.spyOn(localDb.records, 'put').mockRejectedValueOnce(
    new DOMException('quota', 'QuotaExceededError'),
  );
  edit('new');
  await saveQueue.flush();
  expect(useSaveStatus.getState().state).toBe('error');
  expect(await row()).toEqual(before);
  await vi.advanceTimersByTimeAsync(5000);
  await saveQueue.flush();
  expect(useSaveStatus.getState().state).toBe('ok');
  expect((await row())?.env).not.toEqual(before?.env);
});
it('advances past a remote clock and increments under frozen time', () => {
  const clock = createHlc('a', () => 1);
  const future = createHlc('b', () => 9999999999).tick();
  clock.observe(future);
  const a = clock.tick(),
    b = clock.tick(),
    c = clock.tick();
  expect(a > future && b > a && c > b).toBe(true);
});
it('preserves an encrypted retry across lock when storage is full', async () => {
  const copy = raw.slice();
  vi.spyOn(localDb.records, 'put').mockRejectedValueOnce(
    new DOMException('quota', 'QuotaExceededError'),
  );
  edit();
  await vault.lock();
  expect(useSaveStatus.getState().state).toBe('error');
  expect(useEntities.getState().records.size).toBe(0);
  await vault.unlock({ userId: 'alice', dekRaw: copy });
  await loadAll();
  expect(selectProfile(useEntities.getState()).therapistName).toBe('Ioana Pop');
  expect((await row())?.dirty).toBe(1);
});
it('signals failure if encryption times out while locking', async () => {
  let internal!: Uint8Array;
  await vault.withDekRaw(async (b) => {
    internal = b;
  });
  vi.spyOn(vault, 'encrypt').mockReturnValueOnce(new Promise(() => {}));
  edit();
  const lock = vault.lock();
  await vi.advanceTimersByTimeAsync(2001);
  await lock;
  expect(useSaveStatus.getState().state).toBe('error');
  expect(internal.every((x) => x === 0)).toBe(true);
});
it('never saves to a wiped or switched account', async () => {
  edit();
  await wipeLocal();
  await saveQueue.flush();
  expect(await row()).toBeUndefined();
  await localDb.meta.put({ key: 'userId', value: 'bob' });
  await saveQueue.flush();
  expect(await row()).toBeUndefined();
});
it('rebases edits on a row written by a different tab', async () => {
  edit();
  await saveQueue.flush();
  useEntities.getState().reset();
  useEntities.getState().put('profile', id, { practiceName: 'Cabinet' });
  await saveQueue.flush();
  await loadAll();
  expect(selectProfile(useEntities.getState())).toMatchObject({
    therapistName: 'Ioana Pop',
    practiceName: 'Cabinet',
  });
});
it.each([true, false])('keeps unsaved fields only for the same replica, wipe=%s', async (wipe) => {
  const copy = raw.slice();
  const fail = vi
    .spyOn(localDb.records, 'put')
    .mockRejectedValue(new DOMException('quota', 'QuotaExceededError'));
  edit();
  await vault.lock();
  if (wipe) await wipeLocal();
  await vault.unlock({ userId: 'alice', dekRaw: copy });
  await loadAll();
  fail.mockRestore();
  if (!wipe) useEntities.getState().put('profile', id, { practiceName: 'Cabinet' });
  await saveQueue.flush();
  await loadAll();
  expect(selectProfile(useEntities.getState()).therapistName).toBe(wipe ? '' : 'Ioana Pop');
});
it('remains locked and clears state if saveQueue.resume fails during unlock', async () => {
  await vault.lock();
  vi.spyOn(saveQueue, 'resume').mockRejectedValueOnce(new Error('resume-failed'));
  const candidate = crypto.getRandomValues(new Uint8Array(32));
  await expect(vault.unlock({ userId: 'alice', dekRaw: candidate })).rejects.toThrow(
    'resume-failed',
  );
  expect(vault.isUnlocked()).toBe(false);
  expect(vault.userId).toBeNull();
});
it('clones dekRaw so caller zeroing cannot corrupt the unlocked vault', async () => {
  await vault.lock();
  const candidate = crypto.getRandomValues(new Uint8Array(32));
  await vault.unlock({ userId: 'alice', dekRaw: candidate });
  const proofBefore = await vault.dekProof();
  candidate.fill(0);
  expect(await vault.dekProof()).toEqual(proofBefore);
});
it('concurrent rejecting unlock does not disturb an already-unlocked vault', async () => {
  edit('Ioana Pop');
  await saveQueue.flush();
  const env = (await row())?.env;
  if (!env) throw Error();
  const aliceKey = raw.slice();
  await vault.lock();

  // Race two concurrent unlocks at the same epoch: one succeeds for alice, the other rejects.
  const first = vault.unlock({ userId: 'alice', dekRaw: aliceKey });
  const second = vault.unlock({
    userId: 'bob',
    dekRaw: crypto.getRandomValues(new Uint8Array(32)),
  });
  await expect(first).resolves.toBeUndefined();
  await expect(second).rejects.toThrow(/different account|expired/);

  expect(vault.isUnlocked()).toBe(true);
  expect(vault.userId).toBe('alice');
  await expect(vault.decrypt(id, env)).resolves.toMatchObject({
    id,
    data: { therapistName: 'Ioana Pop' },
  });
});
