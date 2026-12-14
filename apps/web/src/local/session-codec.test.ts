import { gzipSync } from 'node:zlib';
import { afterEach, expect, it, vi } from 'vitest';
import { compressSession, decodeRecord } from './session-codec';

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each(['native', 'fallback'])(
  'rejects invalid gzip and bounds decompression with %s',
  async (mode) => {
    if (mode === 'fallback') vi.stubGlobal('DecompressionStream', undefined);
    const marker = Buffer.from('DCG1');
    await expect(decodeRecord(marker)).rejects.toThrow();
    const large = Buffer.alloc(8 * 1024 * 1024 + 1);
    expect(await compressSession(large)).toBeNull();
    await expect(decodeRecord(Buffer.concat([marker, gzipSync(large)]))).rejects.toThrow(
      'record too large',
    );
  },
);
