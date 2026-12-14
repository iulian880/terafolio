import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { compressSession, decodeRecord } from './session-codec';

it('rejects invalid gzip and bounds decompression even when input is tiny', async () => {
  const marker = Buffer.from('DCG1');
  await expect(decodeRecord(marker)).rejects.toThrow();
  const large = Buffer.alloc(8 * 1024 * 1024 + 1);
  expect(await compressSession(large)).toBeNull();
  await expect(decodeRecord(Buffer.concat([marker, gzipSync(large)]))).rejects.toThrow(
    'record too large',
  );
});
