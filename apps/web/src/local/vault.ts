import { compressSession, decodeRecord } from './session-codec';
import { revokeDownloads } from '../lib/download-urls';
import { z } from 'zod';
import {
  aadBlob,
  aadRecord,
  AppointmentDataSchema,
  ClientDataSchema,
  createRecordPayloadSchema,
  DocumentDataSchema,
  ProfileDataSchema,
  ReceiptDataSchema,
  ScaleResultDataSchema,
  SessionDataSchema,
  utf8,
  type Envelope,
} from '@terafolio/shared';
import { DecryptError, open, seal } from '../crypto/aead';
import { dekProof, importDek } from '../crypto/dek';
import { createHlc } from './hlc';
import { localDb } from './db';
import { getDeviceId } from './device';
import { useEntities, type Payload } from './entities';
import { saveQueue } from './save-queue';

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

const schema = z.discriminatedUnion('kind', [
  createRecordPayloadSchema(ProfileDataSchema).extend({ kind: z.literal('profile') }),
  createRecordPayloadSchema(ClientDataSchema).extend({ kind: z.literal('client') }),
  createRecordPayloadSchema(SessionDataSchema).extend({ kind: z.literal('session') }),
  createRecordPayloadSchema(AppointmentDataSchema).extend({ kind: z.literal('appointment') }),
  createRecordPayloadSchema(ScaleResultDataSchema).extend({ kind: z.literal('scale') }),
  createRecordPayloadSchema(DocumentDataSchema).extend({ kind: z.literal('document') }),
  createRecordPayloadSchema(ReceiptDataSchema).extend({ kind: z.literal('receipt') }),
]);
class Vault {
  private raw: Uint8Array | null = null;
  private key: CryptoKey | null = null;
  private listeners = new Set<() => void>();
  private closing?: Promise<void>;
  userId: string | null = null;
  epoch = 0;
  deviceId = '';
  hlc = createHlc('');
  isUnlocked() {
    return !!this.key && !this.closing;
  }
  async unlock({ userId, dekRaw }: { userId: string; dekRaw: Uint8Array }) {
    if (this.closing) await this.closing;
    if (this.key) await this.lock();
    const epoch = this.epoch;
    const rawCopy = new Uint8Array(dekRaw);
    let releaseLock: (() => void) | undefined;
    let assigned = false;
    try {
      const key = await importDek(rawCopy);
      const id = await localDb.transaction('rw', localDb.meta, async () => {
        const owner = await localDb.meta.get('userId');
        if (owner && owner.value !== userId) throw Error('different account');
        await localDb.meta.put({ key: 'userId', value: userId });
        return getDeviceId();
      });
      if (this.epoch !== epoch || this.key) {
        throw Error('expired');
      }
      if (globalThis.navigator?.locks) {
        await new Promise<void>((resolve, reject) => {
          void navigator.locks
            .request('terafolio-replica', { mode: 'shared' }, async () => {
              if (this.epoch !== epoch || this.key) {
                reject(Error('expired'));
                return;
              }
              await new Promise<void>((release) => {
                const done = () => {
                  off();
                  release();
                };
                const off = this.onLock(done);
                releaseLock = done;
                resolve();
              });
            })
            .catch(reject);
        });
      }
      if (this.epoch !== epoch || this.key) {
        throw Error('expired');
      }
      assigned = true;
      this.deviceId = id;
      this.hlc = createHlc(id);
      this.userId = userId;
      this.raw = rawCopy;
      this.key = key;
      await saveQueue.resume(userId);
    } catch (e) {
      rawCopy.fill(0);
      releaseLock?.();
      if (assigned) {
        this.raw = null;
        this.key = null;
        this.userId = null;
        this.epoch++;
        saveQueue.clear();
      }
      throw e;
    }
  }
  lock() {
    revokeDownloads();
    return (this.closing ??= this.clear().finally(() => {
      this.closing = undefined;
    }));
  }
  private async clear() {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        saveQueue.flush(),
        new Promise<void>((r) => {
          timeout = setTimeout(r, 2000);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
      revokeDownloads();
      this.raw?.fill(0);
      this.raw = null;
      this.key = null;
      this.userId = null;
      this.epoch++;
      saveQueue.clear();
      useEntities.getState().reset();
      for (const fn of this.listeners) fn();
    }
  }
  onLock(cb: () => void) {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }
  async withDekRaw<T>(fn: (raw: Uint8Array) => Promise<T>) {
    if (!this.raw || this.closing) throw Error('locked');
    const epoch = this.epoch;
    const result = await fn(this.raw);
    if (epoch !== this.epoch || this.closing) throw Error('expired');
    return result;
  }
  dekProof() {
    return this.withDekRaw(dekProof);
  }
  async sealPrivate(purpose: string, value: unknown) {
    if (!this.isUnlocked() || !this.key || !this.userId) throw Error('locked');
    const epoch = this.epoch;
    const bytes = utf8(JSON.stringify(value));
    try {
      const envelope = await seal(
        this.key,
        bytes,
        'terafolio:private:v1:' + this.userId + ':' + purpose,
      );
      if (this.epoch !== epoch || !this.isUnlocked()) throw Error('expired');
      return envelope;
    } finally {
      bytes.fill(0);
    }
  }
  async openPrivate(purpose: string, envelope: Envelope): Promise<unknown> {
    if (!this.isUnlocked() || !this.key || !this.userId) throw Error('locked');
    const epoch = this.epoch;
    const bytes = await open(
      this.key,
      envelope,
      'terafolio:private:v1:' + this.userId + ':' + purpose,
    );
    try {
      if (this.epoch !== epoch || !this.isUnlocked()) throw Error('expired');
      return JSON.parse(new TextDecoder().decode(bytes));
    } finally {
      bytes.fill(0);
    }
  }
  async encrypt(id: string, payload: Payload) {
    if (!this.key || !this.userId || id !== payload.id) throw Error('locked');
    const bytes = utf8(JSON.stringify(schema.parse(payload)));
    try {
      return await seal(this.key, bytes, aadRecord(this.userId, id));
    } finally {
      bytes.fill(0);
    }
  }
  async compressForSync(id: string, payload: Payload) {
    if (!this.key || !this.userId || id !== payload.id) throw Error('locked');
    // The engine calls this only after a regular envelope exceeds the wire
    // limit. A dossier's history or practice materials can also reach it.
    const { key, userId } = this;
    const bytes = utf8(JSON.stringify(schema.parse(payload)));
    try {
      const encoded = await compressSession(bytes);
      if (!encoded) return null;
      try {
        return await seal(key, encoded, aadRecord(userId, id));
      } finally {
        encoded.fill(0);
      }
    } finally {
      bytes.fill(0);
    }
  }
  async decrypt(id: string, env: Envelope, forSave = false): Promise<Payload> {
    if (!this.key || !this.userId || (this.closing && !forSave)) throw Error('locked');
    const epoch = this.epoch;
    const bytes = await open(this.key, env, aadRecord(this.userId, id));
    try {
      const payload = schema.parse(JSON.parse(await decodeRecord(bytes)));
      if (epoch !== this.epoch || payload.id !== id || (this.closing && !forSave))
        throw Error('expired');
      return payload;
    } finally {
      bytes.fill(0);
    }
  }
  async encryptBlob(
    blobId: string,
    bytes: Uint8Array,
  ): Promise<{ ciphertext: Uint8Array; iv: Uint8Array }> {
    if (!this.key || !this.userId || this.closing) throw Error('locked');
    const epoch = this.epoch;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const aad = aadBlob(this.userId, blobId);
    const ctBuf = await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: toBufferSource(aad),
      },
      this.key,
      toBufferSource(bytes),
    );
    if (epoch !== this.epoch || this.closing) throw Error('expired');
    return { ciphertext: new Uint8Array(ctBuf), iv };
  }
  async decryptBlob(blobId: string, ciphertext: Uint8Array, iv: Uint8Array): Promise<Uint8Array> {
    if (!this.key || !this.userId || this.closing) throw Error('locked');
    if (iv.length !== 12 || ciphertext.length === 0) throw new DecryptError('Decryption failed');
    const epoch = this.epoch;
    const aad = aadBlob(this.userId, blobId);
    let ptBuf: ArrayBuffer;
    try {
      ptBuf = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toBufferSource(iv),
          additionalData: toBufferSource(aad),
        },
        this.key,
        toBufferSource(ciphertext),
      );
    } catch {
      throw new DecryptError('Decryption failed');
    }
    if (epoch !== this.epoch || this.closing) throw Error('expired');
    return new Uint8Array(ptBuf);
  }
}
export const vault = new Vault();
