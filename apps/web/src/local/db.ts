import Dexie, { type Table } from 'dexie';
import type { Envelope } from '@terafolio/shared';
import { adoptLegacyDb } from './legacy-db';
export interface RecordRow {
  id: string;
  seq: number;
  env: Envelope | null;
  deleted: boolean;
  dirty: 0 | 1;
  baseEnv: Envelope | null;
  baseSeq: number;
  baseDeleted: boolean;
}
export interface PinRow {
  key: 'pin';
  passkey?: { credentialId: ArrayBuffer; salt: Uint8Array; wrapped: Envelope };
  userId: string;
  /** How many digits the lock screen draws. Unknown for an older PIN until it opens the vault. */
  digits?: number;
  pinSalt: Uint8Array;
  deviceSecret: Uint8Array;
  wrappedDekPin: Envelope;
  failures: number;
  lockedUntil: number;
}
export interface BlobRow {
  id: string;
  iv: Uint8Array;
  ciphertext: Uint8Array;
  size: number;
  lastAccessedAt: number;
  pinned: 0 | 1;
}
export class LocalDb extends Dexie {
  declare records: Table<RecordRow, string>;
  declare meta: Table<{ key: string; value: string | number }, string>;
  declare device: Table<PinRow, string>;
  declare shortcut: Table<
    { userId: string; key: CryptoKey; wrapped: Envelope; locked?: boolean },
    string
  >;
  declare blobs: Table<BlobRow, string>;
  constructor(name = 'terafolio') {
    super(name);
    this.version(1).stores({ records: 'id, dirty', meta: 'key', device: 'key' });
    this.version(2).stores({
      records: '&id, seq, dirty',
      meta: '&key',
      device: '&key',
      blobs: '&id, lastAccessedAt, pinned',
    });
    this.version(3).stores({ shortcut: '&userId' });
  }
}
export const localDb = new LocalDb();
localDb.on('ready', adoptLegacyDb, true);
export async function wipeLocal() {
  await localDb.transaction('rw', localDb.tables, async () => {
    for (const table of localDb.tables) await table.clear();
    await localDb.blobs.clear();
  });
}
