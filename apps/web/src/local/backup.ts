import {
  ALLOWED_DOCUMENT_MIMES,
  ALLOWED_LOGO_MIMES,
  AppointmentDataSchema,
  BACKUP_FORMAT,
  BACKUP_STALE_DAYS,
  BACKUP_VERSION,
  BackupFileSchema,
  BackupPayloadSchema,
  ClientDataSchema,
  DocumentDataSchema,
  KDF_DEFAULT,
  KEY_VERSION,
  MAX_DOCUMENT_BYTES,
  MAX_LOGO_BYTES,
  PROFILE_ID,
  ProfileDataSchema,
  ReceiptDataSchema,
  ScaleResultDataSchema,
  SessionDataSchema,
  b64u,
  backupAad,
  utf8,
  type AnyRecordPayload,
  type BackupBlob,
  type BackupFile,
  type BackupPayload,
  type DocumentMime,
  type EntityKind,
  type KdfParams,
  ACCOUNT_BLOB_QUOTA_BYTES,
  CounterEnsureResponse,
  type CounterName,
  formatClientLabel,
  receiptLabel,
} from '@terafolio/shared';
import type { z } from 'zod';
import { api, ApiError } from '../api/client';
import { DecryptError, open, seal } from '../crypto/aead';
import { deriveMasterKey } from '../crypto/kdf';
import { deleteEncryptedBlob, downloadEncryptedBlob, uploadEncryptedBlob } from './blob-store';
import { localDb } from './db';
import { useEntities } from './entities';
import { vault } from './vault';

export type ImportMode = 'replace' | 'merge';
export type BackupProgress = (done: number, total: number, phase?: 'encrypting') => void;

const LAST_BACKUP_KEY = 'lastBackupAt';
const DAY_MS = 86_400_000;
/** Upper bounds for KDF parameters read from a file, so a crafted backup cannot freeze the tab. */
// A hostile file must not make the tab derive a huge Argon2id key before anything is
// authenticated: 4x the export default memory, twice its passes, at most 2 lanes.
const KDF_LIMITS = { m: 262_144, t: 6, p: 2 } as const;
/**
 * All documents at full quota, base64 inside the payload and base64 again as the encrypted
 * `ct` (16/9 overall), plus room for the records: anything larger is not ours.
 */
export const MAX_BACKUP_BYTES = Math.ceil((ACCOUNT_BLOB_QUOTA_BYTES * 16) / 9) + 64 * 1024 * 1024;
const FILE_METADATA = {
  format: BACKUP_FORMAT,
  v: BACKUP_VERSION,
  kdf: KDF_DEFAULT,
} as const;
// Salt and IV are fixed-width unpadded base64url. The header is ASCII only.
const HEADER_BYTES = JSON.stringify({
  ...FILE_METADATA,
  salt: 'A'.repeat(22),
  iv: 'A'.repeat(16),
  ct: '',
}).length;

/** Unpadded base64url of the encrypted UTF-8 bytes plus the AES-GCM tag. */
export function backupFileBytes(plainBytes: number): number {
  return HEADER_BYTES + Math.ceil(((plainBytes + 16) * 4) / 3);
}

function assertBackupFits(plainBytes: number) {
  if (backupFileBytes(plainBytes) > MAX_BACKUP_BYTES) throw Error('backup_too_large');
}

const MAX_RATE_LIMIT_WAITS = 30;

/** Runs a blob transfer, waiting out the server's per-minute limits instead of failing. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let waits = 0; ; waits++) {
    try {
      return await work();
    } catch (err) {
      if (
        !(err instanceof ApiError) ||
        err.code !== 'rate_limited' ||
        waits >= MAX_RATE_LIMIT_WAITS
      )
        throw err;
      const seconds = Math.min(Math.max(err.retryAfterSec ?? 5, 1), 60);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
}

const DATA_SCHEMAS: Record<EntityKind, z.ZodTypeAny> = {
  profile: ProfileDataSchema,
  client: ClientDataSchema,
  session: SessionDataSchema,
  appointment: AppointmentDataSchema,
  scale: ScaleResultDataSchema,
  document: DocumentDataSchema,
  receipt: ReceiptDataSchema,
};

export function backupFilename(today: string): string {
  return `Backup-Terafolio-${today}.json`;
}

/** True when there is no backup yet or the last one is more than BACKUP_STALE_DAYS old. */
export function isBackupStale(lastBackupAt: string | undefined, today: string): boolean {
  if (!lastBackupAt) return true;
  const last = Date.parse(lastBackupAt);
  if (Number.isNaN(last)) return true;
  const todayMs = Date.parse(`${today}T23:59:59.999Z`);
  return todayMs - last > (BACKUP_STALE_DAYS + 1) * DAY_MS;
}

/** The later of two ISO timestamps; either may be missing. */
function latest(a: string | null | undefined, b: string | null | undefined): string | undefined {
  if (!a) return b ?? undefined;
  if (!b) return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

function profileBackupAt(): string | null | undefined {
  const profile = useEntities.getState().records.get(PROFILE_ID);
  return profile?.kind === 'profile' ? profile.data.lastBackupAt : undefined;
}

/**
 * The last backup from the synced profile; a device from before the field existed may still hold
 * a newer local value, which also counts.
 */
export async function getLastBackupAt(): Promise<string | undefined> {
  const row = await localDb.meta.get(LAST_BACKUP_KEY);
  return latest(profileBackupAt(), typeof row?.value === 'string' ? row.value : undefined);
}

async function backupKey(password: string, salt: Uint8Array, kdf: KdfParams): Promise<CryptoKey> {
  const raw = await deriveMasterKey(password, salt, kdf);
  try {
    return await crypto.subtle.importKey('raw', new Uint8Array(raw), 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
  } finally {
    raw.fill(0);
  }
}

function assertSameVault(epoch: number): void {
  if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('locked');
}

/** Blob ids referenced by live records, with the limits that apply when they are re-uploaded. */
function referencedBlobs(records: Iterable<AnyRecordPayload>) {
  const out = new Map<string, { mime: DocumentMime; logo: boolean }>();
  for (const record of records) {
    if (record.kind === 'document') {
      out.set(record.data.blobId, { mime: record.data.mime as DocumentMime, logo: false });
    } else if (record.kind === 'profile' && record.data.logoBlobId && record.data.logoMime) {
      out.set(record.data.logoBlobId, { mime: record.data.logoMime as DocumentMime, logo: true });
    }
  }
  return out;
}

/** The export needs every document. Without a name, it is the practice logo that is missing. */
export class DocumentUnavailableError extends Error {
  readonly documentName?: string;
  readonly dossier?: string;
  /** The server answered that it does not have it: trying again cannot help. */
  readonly gone: boolean;
  constructor(blobId: string, records: AnyRecordPayload[], cause: unknown) {
    super('backup_document_unavailable', { cause });
    this.gone = cause instanceof ApiError && cause.status === 404;
    const doc = records.find((r) => r.kind === 'document' && r.data.blobId === blobId);
    if (doc?.kind !== 'document') return;
    this.documentName = doc.data.name;
    const client = records.find((r) => r.id === doc.data.clientId);
    if (client?.kind === 'client')
      this.dossier = formatClientLabel(client.data.number, client.data.code);
  }
}

/**
 * Builds an encrypted backup of every live record and every document/logo, decrypted from
 * the account and re-encrypted under the backup password. Nothing partial is ever returned.
 */
export async function exportBackup(password: string, onProgress?: BackupProgress): Promise<Blob> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  const records = [...useEntities.getState().records.values()];
  const wanted = [...referencedBlobs(records)];
  const total = wanted.length + 1;
  onProgress?.(0, total);

  // Count each record before allocating a single huge string or fetching any
  // attachments. In particular the uncompressed revision history can be large.
  const exportedAt = new Date().toISOString();
  let plainBytes = JSON.stringify({ exportedAt, records: [], blobs: [] }).length;
  for (const [index, record] of records.entries()) {
    const bytes = utf8(JSON.stringify(record));
    plainBytes += bytes.length + (index ? 1 : 0);
    bytes.fill(0);
    assertBackupFits(plainBytes);
  }
  const blobs: BackupBlob[] = [];
  for (const [index, [id, info]] of wanted.entries()) {
    let bytes: Uint8Array;
    try {
      bytes = await patiently(() => downloadEncryptedBlob(id, { evictFirst: true }));
    } catch (err) {
      if (err instanceof Error && err.message === 'locked') throw err;
      throw new DocumentUnavailableError(id, records, err);
    }
    try {
      assertSameVault(epoch);
      const blob = { id, mime: info.mime, data: '' };
      plainBytes +=
        JSON.stringify(blob).length + Math.ceil((bytes.length * 4) / 3) + (index ? 1 : 0);
      assertBackupFits(plainBytes);
      blobs.push({ ...blob, data: b64u.encode(bytes) });
    } finally {
      bytes.fill(0);
    }
    onProgress?.(index + 1, total);
  }

  // Key derivation and sealing run for a while on large backups: say so instead of stalling.
  onProgress?.(total - 1, total, 'encrypting');
  const payload: BackupPayload = { exportedAt, records, blobs };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await backupKey(password, salt, KDF_DEFAULT);
  assertSameVault(epoch);
  const plain = utf8(JSON.stringify(payload));
  const envelope = await seal(key, plain, backupAad(FILE_METADATA)).finally(() => plain.fill(0));
  assertSameVault(epoch);

  const file: BackupFile = {
    ...FILE_METADATA,
    salt: b64u.encode(salt),
    iv: envelope.iv,
    ct: envelope.ct,
  };
  // Built from parts so the large `ct` string is not copied into one more JSON string.
  const { ct, ...head } = file;
  const prefix = JSON.stringify(head).slice(0, -1);
  const output = new Blob([prefix, ',"ct":"', ct, '"}'], { type: 'application/json' });
  if (output.size > MAX_BACKUP_BYTES) throw Error('backup_too_large');
  onProgress?.(total, total);
  return output;
}

/** Called once the backup file has been handed to the browser to save. */
export async function markBackupSaved(): Promise<void> {
  useEntities.getState().put('profile', PROFILE_ID, { lastBackupAt: new Date().toISOString() });
}

/** Decrypts and validates a backup file. Never writes anything. */
export async function readBackup(file: Blob, password: string): Promise<BackupPayload> {
  if (file.size > MAX_BACKUP_BYTES) throw Error('backup_invalid');
  let parsed: BackupFile;
  try {
    const result = BackupFileSchema.safeParse(JSON.parse(await file.text()));
    if (!result.success) throw Error();
    parsed = result.data;
  } catch {
    throw Error('backup_invalid');
  }
  const { m, t, p } = parsed.kdf;
  if (m > KDF_LIMITS.m || t > KDF_LIMITS.t || p > KDF_LIMITS.p) throw Error('backup_invalid');

  let plain: Uint8Array;
  try {
    const key = await backupKey(password, b64u.decode(parsed.salt), parsed.kdf);
    plain = await open(key, { v: KEY_VERSION, iv: parsed.iv, ct: parsed.ct }, backupAad(parsed));
  } catch (err) {
    if (err instanceof DecryptError) throw Error('backup_wrong_password', { cause: err });
    throw Error('backup_invalid', { cause: err });
  }

  try {
    const payload = BackupPayloadSchema.parse(JSON.parse(new TextDecoder().decode(plain)));
    for (const record of payload.records) {
      const result = DATA_SCHEMAS[record.kind].safeParse(record.data);
      if (!result.success || record.deletedHlc !== null) throw Error();
    }
    const known = referencedBlobs(payload.records as AnyRecordPayload[]);
    for (const blob of payload.blobs) {
      const info = known.get(blob.id);
      const allowed: readonly string[] = info?.logo ? ALLOWED_LOGO_MIMES : ALLOWED_DOCUMENT_MIMES;
      if (!info || !allowed.includes(blob.mime)) throw Error();
    }
    return payload;
  } catch {
    throw Error('backup_invalid');
  } finally {
    plain.fill(0);
  }
}

/**
 * Writes a validated backup into the unlocked account. Documents are uploaded first, under the
 * current account's key and with their original ids; records are written only after every
 * upload succeeded. `merge` adds missing ids only; `replace` makes the account equal the backup.
 */
export async function importBackup(
  payload: BackupPayload,
  mode: ImportMode,
  onProgress?: BackupProgress,
): Promise<{ records: number; documents: number; skippedReceipts: string[] }> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  const store = useEntities.getState();
  const current = new Map(store.records);
  const incoming = payload.records as AnyRecordPayload[];

  // An issued receipt cannot take another number: on a clash the account's own one stays.
  const taken = new Set<string>();
  for (const record of current.values())
    if (record.kind === 'receipt') taken.add(receiptLabel(record.data));
  const skippedReceipts: string[] = [];
  const toWrite = incoming.filter((record) => {
    if (mode === 'replace') return true;
    if (record.kind === 'profile') return !current.has(PROFILE_ID);
    if (current.has(record.id)) return false;
    if (record.kind !== 'receipt' || !taken.has(receiptLabel(record.data))) return true;
    skippedReceipts.push(receiptLabel(record.data));
    return false;
  });
  const needed = referencedBlobs(toWrite);
  const uploads = payload.blobs.filter((blob) => needed.has(blob.id));
  const total = uploads.length + 1;
  onProgress?.(0, total);

  for (const [index, blob] of uploads.entries()) {
    const logo = needed.get(blob.id)?.logo ?? false;
    await patiently(() =>
      uploadEncryptedBlob(b64u.decode(blob.data), {
        blobId: blob.id,
        declaredMime: blob.mime,
        maxBytes: logo ? MAX_LOGO_BYTES : MAX_DOCUMENT_BYTES,
        allowedMimes: logo ? ALLOWED_LOGO_MIMES : ALLOWED_DOCUMENT_MIMES,
        pinOffline: logo,
        kind: logo ? 'logo' : 'document',
      }),
    );
    assertSameVault(epoch);
    onProgress?.(index + 1, total);
  }

  const writes = mode === 'merge' ? avoidCollisions(toWrite, current) : toWrite;
  await raiseCounters(writes);
  assertSameVault(epoch);

  if (mode === 'replace') {
    const keep = new Set(incoming.map((record) => record.id));
    for (const record of current.values()) {
      if (record.kind !== 'profile' && !keep.has(record.id)) store.remove(record.kind, record.id);
    }
  }

  const currentBackupAt = profileBackupAt();
  for (const record of writes) {
    const existing = current.get(record.id);
    // A backup without a logo must clear the current one, not leave a dangling id.
    // An older backup never moves the last backup date back.
    const data =
      record.kind === 'profile'
        ? {
            logoBlobId: null,
            logoMime: null,
            ...record.data,
            lastBackupAt: latest(currentBackupAt, record.data.lastBackupAt) ?? null,
          }
        : record.data;
    if (existing && existing.kind === record.kind) {
      // Overwrite in place: re-creating a removed id would race its own tombstone in sync.
      store.put(record.kind, record.id, data as never);
    } else if (record.kind === 'profile') {
      store.put('profile', PROFILE_ID, data as never);
    } else {
      if (existing) store.remove(existing.kind, existing.id);
      store.create(record.kind, record.id, data as never);
    }
  }
  assertSameVault(epoch);

  // Orphans are judged against what the account references now, after every write.
  const orphanBlobs: string[] = [];
  if (mode === 'replace') {
    const stillUsed = referencedBlobs(useEntities.getState().records.values());
    for (const [blobId] of referencedBlobs(current.values())) {
      if (!stillUsed.has(blobId)) orphanBlobs.push(blobId);
    }
  }
  for (const blobId of orphanBlobs) {
    await deleteEncryptedBlob(blobId).catch(() => undefined);
  }
  onProgress?.(total, total);
  return { records: toWrite.length, documents: uploads.length, skippedReceipts };
}

/**
 * In a merge, a restored dossier or protocol whose official number is already taken gets a
 * provisional one (the next sync allocates a fresh official number), and a restored dossier
 * whose code is used by an active or paused dossier comes back closed (`incheiat`).
 */
function avoidCollisions(
  records: AnyRecordPayload[],
  current: Map<string, AnyRecordPayload>,
): AnyRecordPayload[] {
  const numbers = new Set<number>();
  const codes = new Set<string>();
  const protocols = new Set<number>();
  for (const record of current.values()) {
    if (record.kind === 'client') {
      if (!record.data.numberProvisional) numbers.add(record.data.number);
      if (record.data.status !== 'incheiat') codes.add(record.data.code.toUpperCase());
    } else if (record.kind === 'session' && !record.data.protocolProvisional) {
      protocols.add(record.data.protocolNo);
    }
  }
  return records.map((record) => {
    if (record.kind === 'client') {
      const data = { ...record.data };
      if (!data.numberProvisional && numbers.has(data.number)) data.numberProvisional = true;
      if (data.status !== 'incheiat' && codes.has(data.code.toUpperCase()))
        data.status = 'incheiat';
      return { ...record, data };
    }
    if (
      record.kind === 'session' &&
      !record.data.protocolProvisional &&
      protocols.has(record.data.protocolNo)
    ) {
      const data = { ...record.data, protocolProvisional: true };
      delete data.allocationId;
      return { ...record, data };
    }
    return record;
  });
}

/** Moves the account's counters past every restored official number, before anything is written. */
async function raiseCounters(records: AnyRecordPayload[]): Promise<void> {
  let client = 0;
  let protocol = 0;
  let receipt = 0;
  for (const record of records) {
    if (record.kind === 'client' && !record.data.numberProvisional)
      client = Math.max(client, record.data.number);
    if (record.kind === 'session' && !record.data.protocolProvisional)
      protocol = Math.max(protocol, record.data.protocolNo);
    if (record.kind === 'receipt') receipt = Math.max(receipt, record.data.number);
  }
  const headers = vault.userId ? { 'X-Terafolio-User': vault.userId } : undefined;
  const ensure = (name: CounterName, atLeast: number) =>
    api.post(`/counters/${name}/ensure`, { atLeast }, CounterEnsureResponse, headers);
  if (client > 0) await ensure('client', client);
  if (protocol > 0) await ensure('protocol', protocol);
  if (receipt > 0) await ensure('receipt', receipt);
}
