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

it('does not receive its own lock', async () => {
  const cb = vi.fn();
  const off = onRemoteLock(cb);
  broadcastLock();
  await new Promise((resolve) => setTimeout(resolve, 30));
  off();
  expect(cb).not.toHaveBeenCalled();
});
