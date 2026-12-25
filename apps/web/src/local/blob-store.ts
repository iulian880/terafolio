import {
  ALLOWED_DOCUMENT_MIMES,
  ApiErrorSchema,
  b64u,
  BlobListResponse,
  BlobPutResponse,
  BlobQuotaResponse,
  detectSafeFileMime,
  DocumentDataSchema,
  LOCAL_BLOB_CACHE_MAX_BYTES,
  MAX_DOCUMENT_BYTES,
  uuid7,
  type DocumentMime,
} from '@terafolio/shared';
import { ApiError, NetworkError } from '../api/client';
import { localDb } from './db';
import {
  selectClient,
  selectDocument,
  selectDocuments,
  selectProfile,
  useEntities,
  type DocumentRecord,
} from './entities';
import { saveQueue } from './save-queue';
import { vault } from './vault';

const BLOB_FETCH_TIMEOUT_MS = 30000;
/** Largest ciphertext the server accepts (document cap + GCM tag); anything bigger is refused. */
const MAX_BLOB_CIPHERTEXT_BYTES = MAX_DOCUMENT_BYTES + 16;
/**
 * A server blob no record points at is deleted only after this long, so an upload whose
 * record is still waiting to be pushed from another (offline) device is never lost.
 */
export const BLOB_ORPHAN_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

function assertEpoch(epoch: number): void {
  if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let raw: string;
  try {
    raw = await response.text();
  } catch {
    return new ApiError(response.status, 'internal');
  }
  let value: unknown;
  try {
    value = raw ? JSON.parse(raw) : undefined;
  } catch {
    return new ApiError(response.status, 'internal');
  }
  const err = ApiErrorSchema.safeParse(value);
  return new ApiError(response.status, err.data?.error ?? 'internal', err.data?.retryAfterSec);
}

export interface UploadEncryptedBlobOptions {
  maxBytes: number;
  declaredMime: string;
  allowedMimes?: readonly DocumentMime[];
  pinOffline?: boolean;
  blobId?: string;
  /** Sent as X-Terafolio-Blob-Kind; the server caps `logo` uploads lower. */
  kind?: 'logo' | 'document';
}

export interface UploadEncryptedBlobResult {
  blobId: string;
  mime: DocumentMime;
  size: number;
  quota: BlobQuotaResponse;
}

export async function uploadEncryptedBlob(
  bytes: Uint8Array,
  opts: UploadEncryptedBlobOptions,
): Promise<UploadEncryptedBlobResult> {
  if (!vault.isUnlocked() || !vault.userId) throw Error('locked');
  const epoch = vault.epoch;
  const userId = vault.userId;

  if (bytes.byteLength < 1) throw Error('empty_file');
  if (bytes.byteLength > opts.maxBytes) throw Error('file_too_large');

  const detected = detectSafeFileMime(bytes, opts.declaredMime);
  const allowed = opts.allowedMimes ?? ALLOWED_DOCUMENT_MIMES;
  if (!detected || !allowed.includes(detected)) {
    throw Error('unsupported_file_type');
  }

  const blobId = opts.blobId ?? uuid7();
  const { ciphertext, iv } = await vault.encryptBlob(blobId, bytes);
  assertEpoch(epoch);

  let response: Response;
  let raw: string;
  try {
    response = await fetch(`/api/blobs/${encodeURIComponent(blobId)}`, {
      method: 'PUT',
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(BLOB_FETCH_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Terafolio-Blob-IV': b64u.encode(iv),
        'X-Terafolio-Blob-Kind': opts.kind ?? 'document',
        'X-Terafolio-CSRF': '1',
        'X-Terafolio-User': userId,
      },
      body: toBufferSource(ciphertext),
    });
    raw = await response.text();
  } catch {
    throw new NetworkError();
  }
  assertEpoch(epoch);

  let value: unknown;
  try {
    value = raw ? JSON.parse(raw) : undefined;
  } catch {
    throw new ApiError(response.status, 'internal');
  }
  if (!response.ok) {
    const err = ApiErrorSchema.safeParse(value);
    throw new ApiError(response.status, err.data?.error ?? 'internal', err.data?.retryAfterSec);
  }
  const putResult = BlobPutResponse.parse(value);

  await localDb.blobs.put({
    id: blobId,
    iv,
    ciphertext,
    size: ciphertext.byteLength,
    lastAccessedAt: Date.now(),
    pinned: opts.pinOffline ? 1 : 0,
  });
  assertEpoch(epoch);

  await evictBlobCacheLru();
  assertEpoch(epoch);

  return {
    blobId,
    mime: detected,
    size: bytes.byteLength,
    quota: {
      usedBytes: putResult.usedBytes,
      quotaBytes: putResult.quotaBytes,
    },
  };
}

/**
 * With `evictFirst` the downloaded copy is the first to go when space runs out: a backup that was cut short
 * continues from it, and it never pushes out a document added or opened on this device.
 */
export async function downloadEncryptedBlob(
  blobId: string,
  opts?: { cacheOnly?: boolean; evictFirst?: boolean },
): Promise<Uint8Array> {
  if (!vault.isUnlocked() || !vault.userId) throw Error('locked');
  const epoch = vault.epoch;
  const userId = vault.userId;

  const cached = await localDb.blobs.get(blobId);
  assertEpoch(epoch);

  if (cached) {
    if (!opts?.evictFirst) {
      await localDb.blobs.update(blobId, { lastAccessedAt: Date.now() });
      assertEpoch(epoch);
    }
    const plaintext = await vault.decryptBlob(blobId, cached.ciphertext, cached.iv);
    assertEpoch(epoch);
    return plaintext;
  }

  if (opts?.cacheOnly || !isOnline()) {
    throw Error('offline_not_cached');
  }

  let response: Response;
  try {
    response = await fetch(`/api/blobs/${encodeURIComponent(blobId)}`, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(BLOB_FETCH_TIMEOUT_MS),
      headers: {
        'X-Terafolio-User': userId,
      },
    });
  } catch {
    throw new NetworkError();
  }
  assertEpoch(epoch);

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const ivHeader = response.headers.get('X-Terafolio-Blob-IV');
  if (!ivHeader) {
    throw new ApiError(500, 'invalid_iv');
  }
  let iv: Uint8Array;
  try {
    iv = b64u.decode(ivHeader);
  } catch {
    throw new ApiError(500, 'invalid_iv');
  }
  if (iv.byteLength !== 12) {
    throw new ApiError(500, 'invalid_iv');
  }

  const declared = Number(response.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BLOB_CIPHERTEXT_BYTES) throw Error('blob_too_large');
  let ciphertext: Uint8Array;
  try {
    ciphertext = new Uint8Array(await response.arrayBuffer());
  } catch {
    throw new NetworkError();
  }
  assertEpoch(epoch);
  if (ciphertext.byteLength > MAX_BLOB_CIPHERTEXT_BYTES) throw Error('blob_too_large');

  const plaintext = await vault.decryptBlob(blobId, ciphertext, iv);
  assertEpoch(epoch);

  await localDb.blobs.put({
    id: blobId,
    iv,
    ciphertext,
    size: ciphertext.byteLength,
    lastAccessedAt: opts?.evictFirst ? 0 : Date.now(),
    pinned: 0,
  });
  assertEpoch(epoch);

  await evictBlobCacheLru();
  assertEpoch(epoch);

  return plaintext;
}

export async function evictBlobCacheLru(
  maxBytes: number = LOCAL_BLOB_CACHE_MAX_BYTES,
): Promise<void> {
  const unpinned = await localDb.blobs.where('pinned').equals(0).toArray();
  unpinned.sort(
    (a, b) => a.lastAccessedAt - b.lastAccessedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  let total = 0;
  for (const row of unpinned) total += row.size;
  if (total <= maxBytes) return;

  const toDelete: string[] = [];
  for (const row of unpinned) {
    if (total <= maxBytes) break;
    toDelete.push(row.id);
    total -= row.size;
  }
  if (toDelete.length > 0) {
    await localDb.blobs.bulkDelete(toDelete);
  }
}

export async function pinBlobOffline(blobId: string, pinned: boolean): Promise<void> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;

  if (pinned) {
    const existing = await localDb.blobs.get(blobId);
    assertEpoch(epoch);
    if (!existing) {
      await downloadEncryptedBlob(blobId);
      assertEpoch(epoch);
    }
    await localDb.blobs.update(blobId, { pinned: 1, lastAccessedAt: Date.now() });
    assertEpoch(epoch);
    return;
  }

  await localDb.blobs.update(blobId, { pinned: 0 });
  assertEpoch(epoch);
  await evictBlobCacheLru();
  assertEpoch(epoch);
}

export async function getCachedBlobIds(): Promise<Map<string, { pinned: boolean; size: number }>> {
  const rows = await localDb.blobs.toArray();
  const map = new Map<string, { pinned: boolean; size: number }>();
  for (const row of rows) {
    map.set(row.id, { pinned: row.pinned === 1, size: row.size });
  }
  return map;
}

export async function deleteEncryptedBlob(blobId: string): Promise<void> {
  const epoch = vault.epoch;
  const userId = vault.userId;
  await localDb.blobs.delete(blobId);
  if (!isOnline() || !userId || !vault.isUnlocked() || vault.epoch !== epoch) return;

  try {
    const response = await fetch(`/api/blobs/${encodeURIComponent(blobId)}`, {
      method: 'DELETE',
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(BLOB_FETCH_TIMEOUT_MS),
      headers: {
        'X-Terafolio-CSRF': '1',
        'X-Terafolio-User': userId,
      },
    });
    if (!response.ok && response.status !== 404) {
      throw await parseErrorResponse(response);
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // Best-effort remote delete: ignore NetworkError / fetch failure
  }
}

/**
 * Deletes server blobs that no document or the profile logo references and that are older
 * than BLOB_ORPHAN_GRACE_MS (left by an interrupted upload or delete). Call only once the
 * replica is fully pulled and nothing is waiting to be pushed. Returns how many it removed.
 */
export async function reconcileOrphanBlobs(now: number = Date.now()): Promise<number> {
  if (!vault.isUnlocked() || !vault.userId || !isOnline()) return 0;
  const epoch = vault.epoch;
  const userId = vault.userId;

  let list: BlobListResponse;
  try {
    const response = await fetch('/api/blobs', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(BLOB_FETCH_TIMEOUT_MS),
      headers: { 'X-Terafolio-User': userId },
    });
    if (!response.ok) return 0;
    list = BlobListResponse.parse(await response.json());
  } catch {
    return 0;
  }
  assertEpoch(epoch);

  const state = useEntities.getState();
  const known = new Set(selectDocuments(state).map((doc) => doc.data.blobId));
  const logo = selectProfile(state).logoBlobId;
  if (logo) known.add(logo);

  let removed = 0;
  for (const blob of list.blobs) {
    if (known.has(blob.id)) continue;
    if (now - Date.parse(blob.createdAt) < BLOB_ORPHAN_GRACE_MS) continue;
    assertEpoch(epoch);
    await deleteEncryptedBlob(blob.id);
    removed++;
  }
  return removed;
}

export async function getBlobQuota(): Promise<BlobQuotaResponse> {
  if (!vault.isUnlocked() || !vault.userId) throw Error('locked');
  const epoch = vault.epoch;
  const userId = vault.userId;

  let response: Response;
  let raw: string;
  try {
    response = await fetch('/api/blobs/quota', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(BLOB_FETCH_TIMEOUT_MS),
      headers: {
        'X-Terafolio-User': userId,
      },
    });
    raw = await response.text();
  } catch {
    throw new NetworkError();
  }
  assertEpoch(epoch);

  let value: unknown;
  try {
    value = raw ? JSON.parse(raw) : undefined;
  } catch {
    throw new ApiError(response.status, 'internal');
  }
  if (!response.ok) {
    const err = ApiErrorSchema.safeParse(value);
    throw new ApiError(response.status, err.data?.error ?? 'internal', err.data?.retryAfterSec);
  }
  return BlobQuotaResponse.parse(value);
}

export async function createDocumentRecord(
  clientId: string,
  file: { name: string; mime: string; bytes: Uint8Array },
  opts?: { pinOffline?: boolean },
): Promise<DocumentRecord> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  if (!selectClient(useEntities.getState(), clientId)) {
    throw Error(`Client not found: ${clientId}`);
  }
  const trimmedName = file.name.trim();
  if (trimmedName.length < 1 || trimmedName.length > 180) {
    throw Error('invalid_document_name');
  }

  const uploaded = await uploadEncryptedBlob(file.bytes, {
    maxBytes: MAX_DOCUMENT_BYTES,
    declaredMime: file.mime,
    allowedMimes: ALLOWED_DOCUMENT_MIMES,
    pinOffline: opts?.pinOffline,
    kind: 'document',
  });
  assertEpoch(epoch);
  if (!selectClient(useEntities.getState(), clientId)) {
    throw Error(`Client not found: ${clientId}`);
  }

  const data = DocumentDataSchema.parse({
    clientId,
    name: file.name,
    mime: uploaded.mime,
    size: file.bytes.byteLength,
    blobId: uploaded.blobId,
  });
  const record = useEntities.getState().create('document', uuid7(), data);
  await saveQueue.flush();
  assertEpoch(epoch);
  return record;
}

export async function deleteDocumentRecord(docId: string): Promise<void> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  const doc = selectDocument(useEntities.getState(), docId);
  if (!doc) return;

  useEntities.getState().remove('document', docId);
  await saveQueue.flush();
  assertEpoch(epoch);

  await deleteEncryptedBlob(doc.data.blobId);
}
