import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALLOWED_DOCUMENT_MIMES,
  ALLOWED_LOGO_MIMES,
  CLIENT_DEFAULTS,
  MAX_DOCUMENT_BYTES,
  MAX_LOGO_BYTES,
  uuid7,
  type ClientData,
} from '@terafolio/shared';
import { FakeServer } from '../../test/fake-server';
import { localDb, wipeLocal } from './db';
import {
  clientRiskScale,
  selectAppointmentsForClient,
  selectClient,
  selectDocuments,
  selectDocumentsForClient,
  selectScales,
  selectScalesForClient,
  selectSessionsForClient,
  useEntities,
} from './entities';
import { createClientRecord, createSessionRecord, deleteClientCascade } from './numbering';
import { saveQueue } from './save-queue';
import { vault } from './vault';
import { createScaleResult, deleteScaleResult } from './scales';
import {
  createDocumentRecord,
  deleteDocumentRecord,
  downloadEncryptedBlob,
  evictBlobCacheLru,
  getBlobQuota,
  getCachedBlobIds,
  pinBlobOffline,
  uploadEncryptedBlob,
} from './blob-store';

function makeClientInput(
  overrides: Partial<Omit<ClientData, 'number' | 'numberProvisional'>> = {},
): Omit<ClientData, 'number' | 'numberProvisional'> {
  return {
    ...CLIENT_DEFAULTS,
    code: 'AB',
    startDate: '2026-04-01',
    fee: 250,
    ...overrides,
  };
}

function makePdfBytes(payload = 'Raport clinic confidențial'): Uint8Array {
  return new TextEncoder().encode(`%PDF-1.7\n${payload}\n%%EOF`);
}

function makePngBytes(extraSize = 32): Uint8Array {
  const bytes = new Uint8Array(8 + extraSize);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  for (let i = 8; i < bytes.length; i++) bytes[i] = (i * 17) & 0xff;
  return bytes;
}

function bytesContainAscii(haystack: Uint8Array, needle: string): boolean {
  const text = new TextDecoder('latin1').decode(haystack);
  return text.includes(needle);
}

describe('blobs, encrypted LRU cache, scales, documents & cascade delete', () => {
  let server: FakeServer;

  beforeEach(async () => {
    server = new FakeServer();
    vi.stubGlobal('fetch', server.fetch.bind(server));
    await vault.unlock({ userId: 'alice', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await vault.lock();
    await wipeLocal();
  });

  describe('scales & selectors', () => {
    it('creates, sorts, deletes scale results and finds the risk in the latest result of each scale', async () => {
      const clientId = await createClientRecord(makeClientInput({ code: 'SC' }), server);

      vi.spyOn(Date, 'now').mockReturnValueOnce(1000);
      const oldPhqId = createScaleResult({
        clientId,
        scale: 'phq9',
        answers: [1, 1, 1, 1, 1, 1, 1, 1, 2],
        difficulty: 2,
        date: '2026-04-01',
      });
      expect(clientRiskScale(useEntities.getState(), clientId)).toBe('phq9');

      vi.spyOn(Date, 'now').mockReturnValueOnce(2000);
      const gadId = createScaleResult({
        clientId,
        scale: 'gad7',
        answers: [1, 2, 1, 0, 1, 2, 1],
        date: '2026-04-05',
      });
      // Latest PHQ-9 still has risk even though a newer GAD-7 was added
      expect(clientRiskScale(useEntities.getState(), clientId)).toBe('phq9');

      vi.spyOn(Date, 'now').mockReturnValueOnce(3000);
      const newerPhqId = createScaleResult({
        clientId,
        scale: 'phq9',
        answers: [1, 0, 1, 0, 0, 0, 1, 0, 0],
        difficulty: 0,
        date: '2026-04-10',
      });
      // Latest PHQ-9 has item 9 = 0 -> risk signal cleared
      expect(clientRiskScale(useEntities.getState(), clientId)).toBeNull();
      const coreId = createScaleResult({
        clientId,
        scale: 'core10',
        answers: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0],
        date: '2026-04-11',
      });
      expect(clientRiskScale(useEntities.getState(), clientId)).toBe('core10');
      deleteScaleResult(coreId);

      const list = selectScalesForClient(useEntities.getState(), clientId);
      expect(list.map((r) => r.id)).toEqual([newerPhqId, gadId, oldPhqId]);
      expect(list[0]?.data.score).toBe(3);
      expect(list[1]?.data.score).toBe(8);
      expect(list[2]?.data.score).toBe(10);
      expect(selectScales(useEntities.getState())).toHaveLength(3);

      deleteScaleResult(newerPhqId);
      expect(selectScalesForClient(useEntities.getState(), clientId)).toHaveLength(2);
      expect(clientRiskScale(useEntities.getState(), clientId)).toBe('phq9');
    });

    it('rejects scale creation for missing client or locked vault', async () => {
      expect(() =>
        createScaleResult({
          clientId: uuid7(),
          scale: 'stres10',
          answers: [5],
        }),
      ).toThrow();

      const clientId = await createClientRecord(makeClientInput({ code: 'LK' }), server);
      await vault.lock();
      expect(() =>
        createScaleResult({
          clientId,
          scale: 'stres10',
          answers: [5],
        }),
      ).toThrow('locked');
    });
  });

  describe('vault.encryptBlob & decryptBlob', () => {
    it('roundtrips bytes and rejects AAD mismatch on wrong blobId', async () => {
      const blobId = uuid7();
      const otherBlobId = uuid7();
      const plaintext = makePdfBytes('Secret terapeutic 123');

      const { ciphertext, iv } = await vault.encryptBlob(blobId, plaintext);
      expect(iv.byteLength).toBe(12);
      expect(bytesContainAscii(ciphertext, 'Secret terapeutic')).toBe(false);

      const decrypted = await vault.decryptBlob(blobId, ciphertext, iv);
      expect(decrypted).toEqual(plaintext);

      await expect(vault.decryptBlob(otherBlobId, ciphertext, iv)).rejects.toThrow();
    });

    it('throws locked when vault is locked', async () => {
      const blobId = uuid7();
      const plaintext = makePdfBytes('Test');
      const { ciphertext, iv } = await vault.encryptBlob(blobId, plaintext);
      await vault.lock();

      await expect(vault.encryptBlob(blobId, plaintext)).rejects.toThrow('locked');
      await expect(vault.decryptBlob(blobId, ciphertext, iv)).rejects.toThrow('locked');
    });
  });

  describe('uploadEncryptedBlob, downloadEncryptedBlob, validation & cache', () => {
    it('uploads encrypted bytes to FakeServer, stores ONLY ciphertext in localDb.blobs, and downloads cleanly', async () => {
      const secretText = 'CONTINUT_CONFIDENTIAL_UNIC_98765';
      const pdf = makePdfBytes(secretText);

      const uploaded = await uploadEncryptedBlob(pdf, {
        maxBytes: MAX_DOCUMENT_BYTES,
        declaredMime: 'application/pdf',
        allowedMimes: ALLOWED_DOCUMENT_MIMES,
      });

      expect(uploaded.mime).toBe('application/pdf');
      expect(uploaded.size).toBe(pdf.byteLength);
      expect(uploaded.quota.usedBytes).toBeGreaterThan(pdf.byteLength);

      // Zero plaintext in IndexedDB
      const cachedRow = await localDb.blobs.get(uploaded.blobId);
      expect(cachedRow).toBeDefined();
      if (!cachedRow) throw Error('Expected cachedRow');
      expect(cachedRow.iv.byteLength).toBe(12);
      expect(cachedRow.pinned).toBe(0);
      expect(bytesContainAscii(cachedRow.ciphertext, secretText)).toBe(false);
      expect(bytesContainAscii(cachedRow.ciphertext, '%PDF-')).toBe(false);

      // Zero plaintext on server
      const serverBlob = server.blobs.get(`alice:${uploaded.blobId}`);
      expect(serverBlob).toBeDefined();
      if (!serverBlob) throw Error('Expected serverBlob');
      expect(bytesContainAscii(serverBlob.ciphertext, secretText)).toBe(false);

      // Quota endpoint reflects stored bytes
      const quota = await getBlobQuota();
      expect(quota.usedBytes).toBe(serverBlob.size);

      // Cache hit works offline (navigator.onLine === false)
      vi.stubGlobal('navigator', { onLine: false });
      server.offline = true;
      const fromCache = await downloadEncryptedBlob(uploaded.blobId);
      expect(fromCache).toEqual(pdf);

      // Clear local cache -> offline throws offline_not_cached
      await localDb.blobs.delete(uploaded.blobId);
      await expect(downloadEncryptedBlob(uploaded.blobId)).rejects.toThrow('offline_not_cached');

      // Back online -> cacheOnly still throws offline_not_cached, normal download fetches from FakeServer
      vi.stubGlobal('navigator', { onLine: true });
      server.offline = false;
      await expect(downloadEncryptedBlob(uploaded.blobId, { cacheOnly: true })).rejects.toThrow(
        'offline_not_cached',
      );

      const fromRemote = await downloadEncryptedBlob(uploaded.blobId);
      expect(fromRemote).toEqual(pdf);
      expect(await localDb.blobs.get(uploaded.blobId)).toBeDefined();
    });

    it('rejects SVG, HTML, unknown binary magic bytes, empty files, and oversized files', async () => {
      const svg = new TextEncoder().encode(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      );
      await expect(
        uploadEncryptedBlob(svg, {
          maxBytes: MAX_DOCUMENT_BYTES,
          declaredMime: 'text/plain',
        }),
      ).rejects.toThrow('unsupported_file_type');

      const html = new TextEncoder().encode('<!DOCTYPE html><html><body>x</body></html>');
      await expect(
        uploadEncryptedBlob(html, {
          maxBytes: MAX_DOCUMENT_BYTES,
          declaredMime: 'text/plain',
        }),
      ).rejects.toThrow('unsupported_file_type');

      const unknownBin = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);
      await expect(
        uploadEncryptedBlob(unknownBin, {
          maxBytes: MAX_DOCUMENT_BYTES,
          declaredMime: 'application/octet-stream',
        }),
      ).rejects.toThrow('unsupported_file_type');

      // PDF rejected when only logo mimes allowed
      await expect(
        uploadEncryptedBlob(makePdfBytes(), {
          maxBytes: MAX_LOGO_BYTES,
          declaredMime: 'application/pdf',
          allowedMimes: ALLOWED_LOGO_MIMES,
        }),
      ).rejects.toThrow('unsupported_file_type');

      // Empty file rejected
      await expect(
        uploadEncryptedBlob(new Uint8Array(0), {
          maxBytes: MAX_DOCUMENT_BYTES,
          declaredMime: 'application/pdf',
        }),
      ).rejects.toThrow('empty_file');

      // Oversized file rejected
      await expect(
        uploadEncryptedBlob(makePngBytes(200), {
          maxBytes: 100,
          declaredMime: 'image/png',
        }),
      ).rejects.toThrow('file_too_large');
    });

    it('evictBlobCacheLru evicts only pinned===0 rows oldest-first and never evicts pinned===1 rows', async () => {
      const b1 = uuid7();
      const b2 = uuid7();
      const b3 = uuid7();
      const bPinned = uuid7();

      await localDb.blobs.bulkPut([
        {
          id: b1,
          iv: new Uint8Array(12),
          ciphertext: new Uint8Array(100),
          size: 100,
          lastAccessedAt: 100,
          pinned: 0,
        },
        {
          id: b2,
          iv: new Uint8Array(12),
          ciphertext: new Uint8Array(100),
          size: 100,
          lastAccessedAt: 200,
          pinned: 0,
        },
        {
          id: b3,
          iv: new Uint8Array(12),
          ciphertext: new Uint8Array(100),
          size: 100,
          lastAccessedAt: 300,
          pinned: 0,
        },
        {
          id: bPinned,
          iv: new Uint8Array(12),
          ciphertext: new Uint8Array(500),
          size: 500,
          lastAccessedAt: 50,
          pinned: 1,
        },
      ]);

      await evictBlobCacheLru(150);

      // b1 and b2 evicted (300 -> 200 -> 100 <= 150), b3 kept, bPinned untouched despite size 500 > 150!
      expect(await localDb.blobs.get(b1)).toBeUndefined();
      expect(await localDb.blobs.get(b2)).toBeUndefined();
      expect(await localDb.blobs.get(b3)).toBeDefined();
      expect(await localDb.blobs.get(bPinned)).toBeDefined();
    });

    it('pinBlobOffline downloads uncached blob when pinning and unpins cleanly', async () => {
      const png = makePngBytes(64);
      const uploaded = await uploadEncryptedBlob(png, {
        maxBytes: MAX_DOCUMENT_BYTES,
        declaredMime: 'image/png',
      });

      await localDb.blobs.delete(uploaded.blobId);
      expect((await getCachedBlobIds()).has(uploaded.blobId)).toBe(false);

      await pinBlobOffline(uploaded.blobId, true);
      const cached = await getCachedBlobIds();
      expect(cached.get(uploaded.blobId)?.pinned).toBe(true);

      await pinBlobOffline(uploaded.blobId, false);
      const afterUnpin = await getCachedBlobIds();
      expect(afterUnpin.get(uploaded.blobId)?.pinned).toBe(false);
    });

    it('wipeLocal clears localDb.blobs', async () => {
      const uploaded = await uploadEncryptedBlob(makePdfBytes(), {
        maxBytes: MAX_DOCUMENT_BYTES,
        declaredMime: 'application/pdf',
      });
      expect(await localDb.blobs.count()).toBe(1);
      expect(await localDb.blobs.get(uploaded.blobId)).toBeDefined();

      await wipeLocal();
      expect(await localDb.blobs.count()).toBe(0);
    });

    it('guards vault.epoch across await boundaries so lock mid-download never caches blob', async () => {
      const uploaded = await uploadEncryptedBlob(makePdfBytes('Epoch guard'), {
        maxBytes: MAX_DOCUMENT_BYTES,
        declaredMime: 'application/pdf',
      });
      await localDb.blobs.delete(uploaded.blobId);

      const realFetch = server.fetch.bind(server);
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const res = await realFetch(input, init);
        await vault.lock();
        return res;
      });

      await expect(downloadEncryptedBlob(uploaded.blobId)).rejects.toThrow('expired');
      expect(await localDb.blobs.get(uploaded.blobId)).toBeUndefined();
    });
  });

  describe('documents & deleteClientCascade', () => {
    it('creates and deletes document records and cleans up blobs', async () => {
      const clientId = await createClientRecord(makeClientInput({ code: 'DC' }), server);
      const doc = await createDocumentRecord(
        clientId,
        { name: 'evaluare.pdf', mime: 'application/pdf', bytes: makePdfBytes('Evaluare') },
        { pinOffline: true },
      );

      expect(selectDocuments(useEntities.getState())).toHaveLength(1);
      expect(selectDocumentsForClient(useEntities.getState(), clientId)[0]?.id).toBe(doc.id);
      expect((await localDb.blobs.get(doc.data.blobId))?.pinned).toBe(1);
      expect(server.blobs.has(`alice:${doc.data.blobId}`)).toBe(true);

      await deleteDocumentRecord(doc.id);
      expect(selectDocumentsForClient(useEntities.getState(), clientId)).toHaveLength(0);
      expect(await localDb.blobs.get(doc.data.blobId)).toBeUndefined();
      expect(server.blobs.has(`alice:${doc.data.blobId}`)).toBe(false);
    });

    it('deleteClientCascade tombstones client, sessions, appointments, scales, documents and cleans blobs', async () => {
      const c1 = await createClientRecord(makeClientInput({ code: 'C1' }), server);
      const c2 = await createClientRecord(makeClientInput({ code: 'C2' }), server);

      const s1 = await createSessionRecord(c1, undefined, server);
      const a1 = uuid7();
      useEntities.getState().create('appointment', a1, {
        clientId: c1,
        date: '2026-04-20',
        startTime: '10:00',
        tz: 'Europe/Bucharest',
        durationMin: 50,
        status: 'programata',
        note: '',
        series: null,
        overrides: {},
        sessionId: null,
      });
      const sc1 = createScaleResult({
        clientId: c1,
        scale: 'phq9',
        answers: [0, 0, 1, 1, 0, 0, 0, 0, 1],
        difficulty: 1,
        date: '2026-04-12',
      });
      const doc1 = await createDocumentRecord(c1, {
        name: 'fisa.pdf',
        mime: 'application/pdf',
        bytes: makePdfBytes('Fișa client 1'),
      });
      const docOther = await createDocumentRecord(c2, {
        name: 'alt-client.pdf',
        mime: 'application/pdf',
        bytes: makePdfBytes('Fișa client 2'),
      });
      await saveQueue.flush();

      const status = await deleteClientCascade(c1);
      expect(status).toBe('deleted');

      expect(selectClient(useEntities.getState(), c1)).toBeUndefined();
      expect(selectSessionsForClient(useEntities.getState(), c1)).toHaveLength(0);
      expect(selectAppointmentsForClient(useEntities.getState(), c1)).toHaveLength(0);
      expect(selectScalesForClient(useEntities.getState(), c1)).toHaveLength(0);
      expect(selectDocumentsForClient(useEntities.getState(), c1)).toHaveLength(0);

      // Tombstones in IndexedDB
      expect((await localDb.records.get(c1))?.deleted).toBe(true);
      expect((await localDb.records.get(s1))?.deleted).toBe(true);
      expect((await localDb.records.get(a1))?.deleted).toBe(true);
      expect((await localDb.records.get(sc1))?.deleted).toBe(true);
      expect((await localDb.records.get(doc1.id))?.deleted).toBe(true);

      // Client 1's blob removed locally and remotely
      expect(await localDb.blobs.get(doc1.data.blobId)).toBeUndefined();
      expect(server.blobs.has(`alice:${doc1.data.blobId}`)).toBe(false);

      // Client 2's records and blob untouched
      expect(selectClient(useEntities.getState(), c2)).toBeDefined();
      expect(selectDocumentsForClient(useEntities.getState(), c2)).toHaveLength(1);
      expect(await localDb.blobs.get(docOther.data.blobId)).toBeDefined();
      expect(server.blobs.has(`alice:${docOther.data.blobId}`)).toBe(true);
    });

    it('deleteClientCascade ignores NetworkError on remote blob delete when offline', async () => {
      const c1 = await createClientRecord(makeClientInput({ code: 'OF' }), server);
      const doc1 = await createDocumentRecord(c1, {
        name: 'offline.pdf',
        mime: 'application/pdf',
        bytes: makePdfBytes('Offline doc'),
      });
      await saveQueue.flush();

      server.offline = true;
      const status = await deleteClientCascade(c1);
      expect(status).toBe('deleted');
      expect(await localDb.blobs.get(doc1.data.blobId)).toBeUndefined();
      expect((await localDb.records.get(doc1.id))?.deleted).toBe(true);
    });
  });
});
