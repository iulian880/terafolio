import { it, expect, vi } from 'vitest';
import { startIdleLock } from './idle';
import { broadcastLock, onRemoteLock } from './broadcast';
it('locks after the configured inactivity interval and resets on activity', () => {
  vi.useFakeTimers();
  const target = new EventTarget();
  const onIdle = vi.fn();
  const stop = startIdleLock({ minutes: () => 2, onIdle, target });
  vi.advanceTimersByTime(119999);
  expect(onIdle).not.toHaveBeenCalled();
  target.dispatchEvent(new Event('keydown'));
  vi.advanceTimersByTime(119999);
  expect(onIdle).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  expect(onIdle).toHaveBeenCalledTimes(1);
  stop();
  vi.useRealTimers();
});
it('broadcasts lock across connections', async () => {
  const cb = vi.fn();
  const off = onRemoteLock(cb, 'another');
  broadcastLock();
  await vi.waitFor(() => expect(cb).toHaveBeenCalledOnce());
  off();
});

it('locks a tab with the version from before the rename, and is locked by it', async () => {
  // Exactly what that version does with its channel.
  const older = new BroadcastChannel('dc-lock');
  const received = vi.fn();
  older.onmessage = (e) => received(e.data.type, e.data.tab !== 'older');
  const cb = vi.fn();
  const off = onRemoteLock(cb, 'another');
  broadcastLock();
  await vi.waitFor(() => expect(received).toHaveBeenCalledExactlyOnceWith('lock', true));
  // The same lock reaches a current tab once, not once per channel.
  await vi.waitFor(() => expect(cb).toHaveBeenCalledOnce());
  older.postMessage({ type: 'lock', tab: 'older' });
  await vi.waitFor(() => expect(cb).toHaveBeenCalledTimes(2));
  off();
  older.close();
});

it('does not receive its own lock', async () => {
  const cb = vi.fn();
  const off = onRemoteLock(cb);
  broadcastLock();
  await new Promise((resolve) => setTimeout(resolve, 30));
  off();
  expect(cb).not.toHaveBeenCalled();
});
it('locks immediately on visibilitychange when returning after idle threshold', () => {
  vi.useFakeTimers();
  let state: DocumentVisibilityState = 'hidden';
  const fakeDoc = new EventTarget();
  Object.defineProperty(fakeDoc, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  vi.stubGlobal('document', fakeDoc);
  try {
    let current = 1000;
    const target = new EventTarget();
    const onIdle = vi.fn();
    const stop = startIdleLock({ minutes: () => 2, onIdle, now: () => current, target });
    current += 120001;
    expect(onIdle).not.toHaveBeenCalled();
    state = 'visible';
    fakeDoc.dispatchEvent(new Event('visibilitychange'));
    expect(onIdle).toHaveBeenCalledTimes(1);
    stop();
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
