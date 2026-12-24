import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CLIENT_DEFAULTS, MAX_DOCUMENT_BYTES, uuid7 } from '@terafolio/shared';
import { FakeServer } from '../../test/fake-server';
import {
  BLOB_ORPHAN_GRACE_MS,
  createDocumentRecord,
  downloadEncryptedBlob,
  reconcileOrphanBlobs,
} from './blob-store';
import { localDb, wipeLocal } from './db';
import { uploadPracticeLogo } from './logo';
import { createClientRecord } from './numbering';
import { vault } from './vault';

const user = 'alice';
let server: FakeServer;
const pdf = () => new TextEncoder().encode('%PDF-1.7\nfisa\n%%EOF');
function png(): Uint8Array {
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  return bytes;
}

beforeEach(async () => {
  server = new FakeServer();
  vi.stubGlobal('fetch', server.fetch.bind(server));
  await vault.unlock({ userId: user, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await vault.lock();
  await wipeLocal();
});

it('tags uploads with X-Terafolio-Blob-Kind: logo for the practice logo and document otherwise', async () => {
  const clientId = await createClientRecord(
    { ...CLIENT_DEFAULTS, code: 'AB', startDate: '2026-04-01', fee: 100 },
    server,
  );
  const doc = await createDocumentRecord(clientId, {
    name: 'fisa.pdf',
    mime: 'application/pdf',
    bytes: pdf(),
  });
  await uploadPracticeLogo(png(), 'image/png');
  expect(server.blobs.get(`${user}:${doc.data.blobId}`)?.kind).toBe('document');
  const kinds = [...server.blobs.values()].map((b) => b.kind).sort();
  expect(kinds).toEqual(['document', 'logo']);
});

it('deletes only unreferenced server blobs older than the grace period', async () => {
  const clientId = await createClientRecord(
    { ...CLIENT_DEFAULTS, code: 'CD', startDate: '2026-04-01', fee: 100 },
    server,
  );
  const doc = await createDocumentRecord(clientId, {
    name: 'fisa.pdf',
    mime: 'application/pdf',
    bytes: pdf(),
  });
  await uploadPracticeLogo(png(), 'image/png');
  const now = Date.now();
  const old = now - BLOB_ORPHAN_GRACE_MS - 1000;
  const stub = { iv: new Uint8Array(12), ciphertext: new Uint8Array(40), size: 40 };
  const oldOrphan = uuid7();
  const youngOrphan = uuid7();
  server.blobs.set(`${user}:${oldOrphan}`, { ...stub, createdAt: old });
  server.blobs.set(`${user}:${youngOrphan}`, { ...stub, createdAt: now - 60_000 });
  // Referenced blobs stay even when old.
  for (const blob of server.blobs.values()) blob.createdAt ??= old;
  const docBlob = server.blobs.get(`${user}:${doc.data.blobId}`);
  if (docBlob) docBlob.createdAt = old;

  expect(await reconcileOrphanBlobs(now)).toBe(1);
  expect(server.blobs.has(`${user}:${oldOrphan}`)).toBe(false);
  expect(server.blobs.has(`${user}:${youngOrphan}`)).toBe(true);
  expect(server.blobs.has(`${user}:${doc.data.blobId}`)).toBe(true);
  expect(server.blobs.size).toBe(3);
});

it('refuses an oversized downloaded ciphertext and does not cache it', async () => {
  const id = uuid7();
  const size = MAX_DOCUMENT_BYTES + 17;
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(new Uint8Array(64), {
        status: 200,
        headers: {
          'Content-Length': String(size),
          'X-Terafolio-Blob-IV': 'AAAAAAAAAAAAAAAA',
        },
      }),
  );
  await expect(downloadEncryptedBlob(id)).rejects.toThrow('blob_too_large');
  expect(await localDb.blobs.get(id)).toBeUndefined();
});
