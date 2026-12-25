import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import {
  ACCOUNT_BLOB_QUOTA_BYTES,
  CLIENT_DEFAULTS,
  PROFILE_ID,
  b64u,
  uuid7,
} from '@terafolio/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../../test/fake-server';
import { fullHistory, fullMaterials } from '../../test/large-records';
import {
  DocumentUnavailableError,
  MAX_BACKUP_BYTES,
  backupFileBytes,
  backupFilename,
  exportBackup,
  importBackup,
  getLastBackupAt,
  isBackupStale,
  markBackupSaved,
  readBackup,
} from './backup';
import { createDocumentRecord, evictBlobCacheLru } from './blob-store';
import { uploadPracticeLogo } from './logo';
import { localDb, wipeLocal } from './db';
import { useEntities } from './entities';
import { vault } from './vault';

const REASON = 'Anxietate-distinctiva-la-examene-7319';
const PATIENT_NAME = 'Ștefania Marin';
const DOC_TEXT = 'confidential-consent-text-4421';
const PDF = new TextEncoder().encode(`%PDF-1.7\n${DOC_TEXT}\n%%EOF`);
const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);
const PASSWORD = 'parola-de-backup-sigura';

let server: FakeServer;

async function unlockAs(userId: string, dek = crypto.getRandomValues(new Uint8Array(32))) {
  await vault.unlock({ userId, dekRaw: dek });
  return dek;
}

async function seed(): Promise<{ clientId: string; documentId: string; blobId: string }> {
  const clientId = uuid7();
  useEntities.getState().create('client', clientId, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'BK',
    displayName: PATIENT_NAME,
    startDate: '2026-03-01',
    reason: REASON,
  });
  useEntities.getState().put('profile', PROFILE_ID, { therapistName: 'Terapeut Test' });
  const doc = await createDocumentRecord(clientId, {
    name: 'consimtamant.pdf',
    mime: 'application/pdf',
    bytes: PDF,
  });
  return { clientId, documentId: doc.id, blobId: doc.data.blobId };
}

function snapshot() {
  return JSON.stringify([...useEntities.getState().records.entries()]);
}

async function fileText(blob: Blob): Promise<string> {
  return new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
}

beforeEach(async () => {
  server = new FakeServer();
  vi.stubGlobal('fetch', server.fetch.bind(server));
  await unlockAs('backup-a');
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await vault.lock();
  await wipeLocal();
  useEntities.getState().reset();
});

describe('backup criptat', () => {
  it('predicts the import boundary including the GCM tag, header and base64url expansion', () => {
    const largest = Math.floor(((MAX_BACKUP_BYTES - backupFileBytes(2)) * 3) / 4) + 2;
    expect(backupFileBytes(largest)).toBeLessThanOrEqual(MAX_BACKUP_BYTES);
    expect(backupFileBytes(largest + 1)).toBeGreaterThan(MAX_BACKUP_BYTES);
  });

  it('round-trips full dossier history and materials together without clipping', async () => {
    const { clientId } = await seed();
    const noteHistory = fullHistory();
    const materials = fullMaterials();
    useEntities.getState().put('client', clientId, { noteHistory });
    useEntities.getState().put('profile', PROFILE_ID, { materials });
    const file = await exportBackup(PASSWORD);
    const payload = await readBackup(file, PASSWORD);
    expect(file.size).toBe(
      backupFileBytes(new TextEncoder().encode(JSON.stringify(payload)).length),
    );
    expect(payload.records.find((r) => r.id === clientId)?.data).toMatchObject({ noteHistory });
    expect(payload.records.find((r) => r.id === PROFILE_ID)?.data).toMatchObject({ materials });
  });

  it('round-trips every entity kind and document bytes through an encrypted file', async () => {
    const { clientId, documentId, blobId } = await seed();
    const progress: number[] = [];
    const file = await exportBackup(PASSWORD, (done) => progress.push(done));
    expect(file.type).toBe('application/json');
    expect(progress.length).toBeGreaterThan(0);

    const payload = await readBackup(file, PASSWORD);
    expect(payload.records.find((r) => r.id === clientId)?.data).toMatchObject({
      displayName: PATIENT_NAME,
    });
    expect(payload.records.map((r) => r.id).sort()).toEqual(
      [clientId, documentId, PROFILE_ID].sort(),
    );
    expect(payload.blobs).toHaveLength(1);
    expect(payload.blobs[0]?.id).toBe(blobId);
    expect(new TextDecoder().decode(b64u.decode(payload.blobs[0]?.data ?? ''))).toContain(DOC_TEXT);
    expect(await localDb.meta.get('lastBackupAt')).toBeUndefined();
  });

  it('the file contains no plaintext', async () => {
    await seed();
    const text = await fileText(await exportBackup(PASSWORD));
    const parsed = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(['ct', 'format', 'iv', 'kdf', 'salt', 'v']);
    expect(text).not.toContain(REASON);
    expect(text).not.toContain(PATIENT_NAME);
    expect(JSON.stringify(await localDb.records.toArray())).not.toContain(PATIENT_NAME);
    expect(text).not.toContain(DOC_TEXT);
    expect(text).not.toContain('Terapeut Test');
    expect(text).not.toContain(PASSWORD);
  });

  it('wrong password and tampered ct leave local state untouched', async () => {
    await seed();
    const file = await exportBackup(PASSWORD);
    const before = snapshot();
    const blobsBefore = await localDb.blobs.count();

    await expect(readBackup(file, 'alta-parola-gresita')).rejects.toThrow('backup_wrong_password');
    const json = JSON.parse(await fileText(file)) as { ct: string };
    const bytes = b64u.decode(json.ct);
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    const tampered = new Blob([JSON.stringify({ ...json, ct: b64u.encode(bytes) })]);
    await expect(readBackup(tampered, PASSWORD)).rejects.toThrow('backup_wrong_password');
    await expect(readBackup(new Blob(['{"format":"altceva"}']), PASSWORD)).rejects.toThrow(
      'backup_invalid',
    );
    await expect(readBackup(new Blob(['nu e json']), PASSWORD)).rejects.toThrow('backup_invalid');

    expect(snapshot()).toBe(before);
    expect(await localDb.blobs.count()).toBe(blobsBefore);
  });

  it('refuses hostile KDF costs and oversized files before deriving any key', async () => {
    await seed();
    const json = JSON.parse(await fileText(await exportBackup(PASSWORD))) as {
      kdf: { m: number; t: number; p: number };
    };
    for (const kdf of [
      { ...json.kdf, m: 1_048_576 },
      { ...json.kdf, t: 10 },
      { ...json.kdf, p: 4 },
    ]) {
      const hostile = new Blob([JSON.stringify({ ...json, kdf })]);
      await expect(readBackup(hostile, PASSWORD)).rejects.toThrow('backup_invalid');
    }
    const text = vi.fn(async () => '{}');
    const huge = { size: MAX_BACKUP_BYTES + 1, text } as unknown as Blob;
    await expect(readBackup(huge, PASSWORD)).rejects.toThrow('backup_invalid');
    expect(text).not.toHaveBeenCalled();
  });

  it("import into another account re-encrypts records and blobs with that account's DEK", async () => {
    const { clientId, blobId } = await seed();
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);

    await vault.lock();
    await wipeLocal();
    useEntities.getState().reset();
    await unlockAs('backup-b');
    const result = await importBackup(payload, 'merge');
    expect(result).toEqual({ records: 3, documents: 1, skippedReceipts: [] });

    const client = useEntities.getState().records.get(clientId);
    expect(client?.kind === 'client' && client.data.reason).toBe(REASON);
    const stored = server.blobs.get(`backup-b:${blobId}`);
    if (!stored) throw Error('blob was not uploaded for account B');
    const plain = await vault.decryptBlob(blobId, stored.ciphertext, stored.iv);
    expect(new TextDecoder().decode(plain)).toContain(DOC_TEXT);
  });

  it('merge keeps existing records and adds only missing ids', async () => {
    const { clientId } = await seed();
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    useEntities.getState().put('client', clientId, { reason: 'modificat dupa backup' });
    const extra = uuid7();
    useEntities.getState().create('client', extra, {
      ...CLIENT_DEFAULTS,
      number: 2,
      numberProvisional: false,
      code: 'NW',
      startDate: '2026-04-01',
    });
    useEntities.getState().remove('client', clientId);

    const result = await importBackup(payload, 'merge');
    expect(result.records).toBe(1);
    const records = useEntities.getState().records;
    expect(records.has(extra)).toBe(true);
    const restored = records.get(clientId);
    expect(restored?.kind === 'client' && restored.data.reason).toBe(REASON);
  });

  it('replace removes current records and documents first', async () => {
    const { clientId } = await seed();
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    useEntities.getState().put('client', clientId, { reason: 'modificat dupa backup' });
    const extra = uuid7();
    useEntities.getState().create('client', extra, {
      ...CLIENT_DEFAULTS,
      number: 2,
      numberProvisional: false,
      code: 'NW',
      startDate: '2026-04-01',
    });
    const extraDoc = await createDocumentRecord(extra, {
      name: 'in-plus.pdf',
      mime: 'application/pdf',
      bytes: PDF,
    });

    await importBackup(payload, 'replace');
    const records = useEntities.getState().records;
    expect(records.has(extra)).toBe(false);
    const restored = records.get(clientId);
    expect(restored?.kind === 'client' && restored.data.reason).toBe(REASON);
    expect([...records.values()].filter((r) => r.kind === 'document')).toHaveLength(1);
    expect(server.blobs.has(`backup-a:${extraDoc.data.blobId}`)).toBe(false);
  });

  it('export aborts with backup_document_unavailable and returns no blob when a document download fails midway', async () => {
    await seed();
    await localDb.blobs.clear();
    server.blobs.clear();
    await expect(exportBackup(PASSWORD)).rejects.toThrow('backup_document_unavailable');
    expect(await localDb.meta.get('lastBackupAt')).toBeUndefined();
  });

  it('stops at the first missing document in the middle of the list and never fetches the rest', async () => {
    const { clientId, blobId: first } = await seed();
    const second = await createDocumentRecord(clientId, {
      name: 'al-doilea.pdf',
      mime: 'application/pdf',
      bytes: PDF,
    });
    const third = await createDocumentRecord(clientId, {
      name: 'al-treilea.pdf',
      mime: 'application/pdf',
      bytes: PDF,
    });
    await localDb.blobs.clear();
    server.blobs.delete(`backup-a:${second.data.blobId}`);
    const fetched: string[] = [];
    const real = server.fetch.bind(server);
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      fetched.push(new URL(String(input), 'https://test.local').pathname);
      return real(input, init);
    });

    await expect(exportBackup(PASSWORD)).rejects.toThrow('backup_document_unavailable');
    expect(fetched.some((p) => p.includes(first))).toBe(true);
    expect(fetched.some((p) => p.includes(second.data.blobId))).toBe(true);
    expect(fetched.some((p) => p.includes(third.data.blobId))).toBe(false);
  });

  it('names the document it could not download and its dossier', async () => {
    const { clientId } = await seed();
    const lost = await createDocumentRecord(clientId, {
      name: 'scan.pdf',
      mime: 'application/pdf',
      bytes: PDF,
    });
    await localDb.blobs.delete(lost.data.blobId);
    server.blobs.delete(`backup-a:${lost.data.blobId}`);
    await expect(exportBackup(PASSWORD)).rejects.toMatchObject({
      message: 'backup_document_unavailable',
      documentName: 'scan.pdf',
      dossier: '#001 · BK',
      gone: true,
    });
    server.offline = true;
    await expect(exportBackup(PASSWORD)).rejects.toMatchObject({
      documentName: 'scan.pdf',
      gone: false,
    });
    server.offline = false;

    useEntities.getState().remove('document', lost.id);
    await uploadPracticeLogo(PNG, 'image/png');
    await localDb.blobs.clear();
    for (const [key, blob] of server.blobs) if (blob.kind === 'logo') server.blobs.delete(key);
    const logoError: unknown = await exportBackup(PASSWORD).catch((err: unknown) => err);
    expect(logoError).toBeInstanceOf(DocumentUnavailableError);
    expect(logoError).toMatchObject({ documentName: undefined, dossier: undefined });
  });

  it('what the export downloads never pushes out a document kept on this device', async () => {
    const { clientId, blobId: onServer } = await seed();
    const onlyHere = await createDocumentRecord(clientId, {
      name: 'nou.pdf',
      mime: 'application/pdf',
      bytes: PDF,
    });
    await localDb.blobs.delete(onServer);
    server.blobs.delete(`backup-a:${onlyHere.data.blobId}`);
    await localDb.blobs.update(onlyHere.data.blobId, { lastAccessedAt: Date.now() - 60_000 });
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    expect(payload.blobs).toHaveLength(2);
    // With room for one document only, the downloaded one goes, although it is the newer copy.
    const copy = await localDb.blobs.get(onlyHere.data.blobId);
    await evictBlobCacheLru(copy?.size);
    expect((await localDb.blobs.toArray()).map((row) => row.id)).toEqual([onlyHere.data.blobId]);
  });

  it('an export that was cut short does not download the same documents again', async () => {
    const { clientId } = await seed();
    const second = await createDocumentRecord(clientId, {
      name: 'al-doilea.pdf',
      mime: 'application/pdf',
      bytes: PDF,
    });
    await localDb.blobs.clear();
    const key = `backup-a:${second.data.blobId}`;
    const missing = server.blobs.get(key);
    if (!missing) throw Error('missing');
    server.blobs.delete(key);
    await expect(exportBackup(PASSWORD)).rejects.toThrow('backup_document_unavailable');

    server.blobs.set(key, missing);
    const fetched: string[] = [];
    const real = server.fetch.bind(server);
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      fetched.push(new URL(String(input), 'https://test.local').pathname);
      return real(input, init);
    });
    await exportBackup(PASSWORD);
    expect(fetched).toEqual([`/api/blobs/${second.data.blobId}`]);
  });

  it('reports the encrypting phase before the export finishes', async () => {
    await seed();
    const calls: unknown[][] = [];
    await exportBackup(PASSWORD, (...args) => calls.push(args));
    expect(calls.at(-2)).toEqual([1, 2, 'encrypting']);
    expect(calls.at(-1)).toEqual([2, 2]);
  });

  it('imports a file saved before the rename, exactly as the older version wrote it', async () => {
    const saved = readFileSync(new URL('../../test/backup-2026-12-23.json', import.meta.url));
    expect(JSON.parse(saved.toString()).format).toBe('dosare-clienti-backup');
    await expect(readBackup(new Blob([saved]), 'alta-parola-gresita')).rejects.toThrow(
      'backup_wrong_password',
    );
    const payload = await readBackup(new Blob([saved]), PASSWORD);
    expect(await importBackup(payload, 'merge')).toMatchObject({ documents: 1 });
    const client = [...useEntities.getState().records.values()].find((r) => r.kind === 'client');
    expect(client?.kind === 'client' && client.data).toMatchObject({
      number: 7,
      displayName: 'Ștefania Test',
    });
  });

  it('ties the ciphertext to the name in its header', async () => {
    await seed();
    const file = JSON.parse(await fileText(await exportBackup(PASSWORD)));
    expect(file.format).toBe('terafolio-backup');
    const relabelled = new Blob([JSON.stringify({ ...file, format: 'dosare-clienti-backup' })]);
    await expect(readBackup(relabelled, PASSWORD)).rejects.toThrow('backup_wrong_password');
  });

  it('refuses a correctly encrypted file whose record ids are not UUIDs', async () => {
    await seed();
    useEntities.getState().create('client', 'nu-e-uuid', {
      ...CLIENT_DEFAULTS,
      number: 9,
      numberProvisional: false,
      code: 'NU',
      startDate: '2026-03-01',
    });
    const file = await exportBackup(PASSWORD);
    const before = snapshot();
    await expect(readBackup(file, PASSWORD)).rejects.toThrow('backup_invalid');
    expect(snapshot()).toBe(before);
  });

  it('a file of a full document quota still fits under the import size cap', () => {
    // Documents are base64 inside the payload, and the encrypted payload is base64 again.
    expect(MAX_BACKUP_BYTES).toBeGreaterThan(Math.ceil((ACCOUNT_BLOB_QUOTA_BYTES * 16) / 9));
  });

  it('uploads past the blob rate limit by waiting for Retry-After instead of failing', async () => {
    await seed();
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    await vault.lock();
    await wipeLocal();
    useEntities.getState().reset();
    await unlockAs('backup-rl');
    let refused = 0;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PUT' && refused === 0) {
        refused++;
        return new Response(JSON.stringify({ error: 'rate_limited', retryAfterSec: 1 }), {
          status: 429,
        });
      }
      return server.fetch(input, init);
    });
    const result = await importBackup(payload, 'merge');
    expect(refused).toBe(1);
    expect(result.documents).toBe(1);
  });

  it('records the backup time only once the file is saved, not when it is built', async () => {
    await seed();
    await exportBackup(PASSWORD);
    expect(await getLastBackupAt()).toBeUndefined();
    await markBackupSaved();
    expect(await getLastBackupAt()).toEqual(expect.any(String));
  });

  it('marks the backup in the synced profile, with its own field clock', async () => {
    await seed();
    await markBackupSaved();
    const profile = useEntities.getState().records.get(PROFILE_ID);
    expect(profile?.kind === 'profile' && profile.data.lastBackupAt).toEqual(expect.any(String));
    expect(profile?.fields.lastBackupAt).toEqual(expect.any(String));
  });

  it('a backup date synced from another device counts, and so does a newer legacy local one', async () => {
    await seed();
    await localDb.meta.put({ key: 'lastBackupAt', value: '2026-10-01T10:00:00.000Z' });
    useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: '2026-12-01T10:00:00.000Z' });
    expect(await getLastBackupAt()).toBe('2026-12-01T10:00:00.000Z');
    await localDb.meta.put({ key: 'lastBackupAt', value: '2026-12-10T10:00:00.000Z' });
    expect(await getLastBackupAt()).toBe('2026-12-10T10:00:00.000Z');
  });

  it('importing an older backup never moves the last backup date back', async () => {
    await seed();
    useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: '2026-11-01T10:00:00.000Z' });
    const older = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: '2026-12-14T10:00:00.000Z' });
    await importBackup(older, 'replace');
    expect(await getLastBackupAt()).toBe('2026-12-14T10:00:00.000Z');

    useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: '2026-12-20T10:00:00.000Z' });
    const newer = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: '2026-12-14T10:00:00.000Z' });
    await importBackup(newer, 'replace');
    expect(await getLastBackupAt()).toBe('2026-12-20T10:00:00.000Z');
  });

  it('replace without a logo in the backup clears the logo instead of pointing at a deleted blob', async () => {
    await seed();
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    await uploadPracticeLogo(PNG, 'image/png');
    const logoId = (() => {
      const p = useEntities.getState().records.get(PROFILE_ID);
      return p?.kind === 'profile' ? p.data.logoBlobId : undefined;
    })();
    expect(logoId).toEqual(expect.any(String));

    await importBackup(payload, 'replace');
    const profile = useEntities.getState().records.get(PROFILE_ID);
    expect(profile?.kind === 'profile' && profile.data.logoBlobId).toBeFalsy();
    await expect(exportBackup(PASSWORD)).resolves.toBeInstanceOf(Blob);
  });

  it('restoring into a fresh account raises its counters past the restored numbers', async () => {
    const { clientId } = await seed();
    const receipt = {
      series: 'TF',
      number: 7,
      date: '2026-12-01',
      amount: 250,
      payer: 'Ion Exemplu',
      purpose: 'Ședință',
      issuer: { name: 'Cabinet', taxId: '1', address: 'Cluj', licence: '', cashier: 'Ana' },
      clientId,
      sessionId: uuid7(),
      cancelledOn: null,
    };
    const receiptId = uuid7();
    useEntities.getState().create('receipt', receiptId, receipt);
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    await vault.lock();
    await wipeLocal();
    useEntities.getState().reset();
    await unlockAs('backup-c');
    await importBackup(payload, 'merge');
    expect(server.counters.get('backup-c:client')).toBe(1);
    expect(server.counters.get('backup-c:receipt')).toBe(7);
    expect(useEntities.getState().records.get(receiptId)?.data).toEqual(receipt);
  });

  it('merge keeps the receipt of the account when a restored one has the same number', async () => {
    const { clientId } = await seed();
    const receipt = (series: string, number: number, payer: string) => ({
      series,
      number,
      date: '2026-12-01',
      amount: 250,
      payer,
      purpose: 'Ședință',
      issuer: { name: 'Cabinet', taxId: '1', address: 'Cluj', licence: '', cashier: 'Ana' },
      clientId,
      sessionId: uuid7(),
      cancelledOn: null,
    });
    const [clash, next, otherSeries, mine] = [uuid7(), uuid7(), uuid7(), uuid7()];
    const store = useEntities.getState();
    store.create('receipt', clash, receipt('TF', 1, 'Din backup'));
    store.create('receipt', next, receipt('TF', 2, 'Din backup'));
    store.create('receipt', otherSeries, receipt('AB', 1, 'Din backup'));
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    await vault.lock();
    await wipeLocal();
    useEntities.getState().reset();
    await unlockAs('backup-e');
    useEntities.getState().create('receipt', mine, receipt('TF', 1, 'Din cont'));
    const result = await importBackup(payload, 'merge');
    expect(result.skippedReceipts).toEqual(['TF 0001']);
    const { records } = useEntities.getState();
    expect(records.has(clash)).toBe(false);
    expect(records.has(next) && records.has(otherSeries)).toBe(true);
    expect(records.get(mine)?.data).toMatchObject({ number: 1, payer: 'Din cont' });
  });

  it('merge never creates a second active dossier with the same number or code', async () => {
    const { clientId } = await seed();
    const payload = await readBackup(await exportBackup(PASSWORD), PASSWORD);
    await vault.lock();
    await wipeLocal();
    useEntities.getState().reset();
    await unlockAs('backup-d');
    const mine = uuid7();
    useEntities.getState().create('client', mine, {
      ...CLIENT_DEFAULTS,
      number: 1,
      numberProvisional: false,
      code: 'BK',
      startDate: '2026-05-01',
    });
    await importBackup(payload, 'merge');
    const restored = useEntities.getState().records.get(clientId);
    if (restored?.kind !== 'client') throw Error('missing restored client');
    expect(restored.data.numberProvisional).toBe(true);
    expect(restored.data.status).toBe('incheiat');
    const own = useEntities.getState().records.get(mine);
    expect(own?.kind === 'client' && own.data.status).toBe('activ');
  });

  it('names the file by date and flags backups older than 30 days', () => {
    expect(backupFilename('2026-12-14')).toBe('Backup-Terafolio-2026-12-14.json');
    expect(isBackupStale(undefined, '2026-12-14')).toBe(true);
    expect(isBackupStale('2026-11-14T10:00:00.000Z', '2026-12-14')).toBe(false);
    expect(isBackupStale('2026-11-13T10:00:00.000Z', '2026-12-14')).toBe(true);
  });
});
