import { expect, it, vi, afterEach } from 'vitest';
import { vault } from '../local/vault';
import { downloadBlob } from './download';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('revokes every download on lock, pagehide or timeout exactly once', async () => {
  vi.useFakeTimers();
  const revokeObjectURL = vi.fn();
  let n = 0;
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:' + ++n, revokeObjectURL });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const download = () => downloadBlob(new Blob(), 'test.pdf');
  download();
  download();
  await vault.lock();
  expect(revokeObjectURL.mock.calls).toEqual([['blob:1'], ['blob:2']]);
  download();
  window.dispatchEvent(new Event('pagehide'));
  expect(revokeObjectURL).toHaveBeenLastCalledWith('blob:3');
  download();
  vi.advanceTimersByTime(29999);
  expect(revokeObjectURL).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(1);
  expect(revokeObjectURL).toHaveBeenCalledTimes(4);
  expect(revokeObjectURL).toHaveBeenLastCalledWith('blob:4');
});
