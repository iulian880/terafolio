import Dexie, { liveQuery } from 'dexie';
import {
  LONG_TEXT_FIELDS,
  MAX_ENVELOPE_CT_LENGTH,
  type Change,
  type DocumentData,
  PullResponse,
  PushResponse,
  type PullRecord,
  type RecordPayload,
  type ScaleResultData,
} from '@terafolio/shared';
import type { StoreApi } from 'zustand';
import { api, ApiError, NetworkError } from '../api/client';
import { localDb, type RecordRow } from '../local/db';
import { vault } from '../local/vault';
import {
  useEntities,
  type AppointmentRecord,
  type ClientRecord,
  type Payload,
  type ProfileRecord,
  type ReceiptRecord,
  type SessionRecord,
} from '../local/entities';
import { provisionalAfterDeletion, saveQueue, setSyncKick } from '../local/save-queue';
import { reconcileOrphanBlobs } from '../local/blob-store';
import { reconcileProvisionals } from '../local/numbering';
import { canDiscardDraft } from '../local/session-draft';
import { t } from '../text/ro';
import { merge3 } from './merge';
import { useSyncStatus } from './status';

interface Dependencies {
  api: typeof api;
  localDb: typeof localDb;
  vault: Pick<
    typeof vault,
    | 'epoch'
    | 'userId'
    | 'deviceId'
    | 'isUnlocked'
    | 'onLock'
    | 'encrypt'
    | 'decrypt'
    | 'compressForSync'
  >;
  entities: Pick<StoreApi<{ records: Map<string, Payload> }>, 'getState' | 'setState'>;
  hlc: typeof vault.hlc;
  /** Runs once per engine after the first run that pulled everything and pushed everything. */
  afterSync?: () => Promise<unknown>;
}

function mergePayload(base: Payload | null, local: Payload, remote: Payload, now: number): Payload {
  if (local.kind !== remote.kind) throw Error('kind mismatch');
  switch (local.kind) {
    case 'profile':
      return merge3(
        base?.kind === 'profile' ? base : null,
        local,
        remote as ProfileRecord,
        LONG_TEXT_FIELDS.profile,
        now,
      );
    case 'client':
      return merge3(
        base?.kind === 'client' ? base : null,
        local,
        remote as ClientRecord,
        LONG_TEXT_FIELDS.client,
        now,
      );
    case 'session':
      return merge3(
        base?.kind === 'session' ? base : null,
        local,
        remote as SessionRecord,
        LONG_TEXT_FIELDS.session,
        now,
      );
    case 'appointment':
      return merge3(
        base?.kind === 'appointment' ? base : null,
        local,
        remote as AppointmentRecord,
        LONG_TEXT_FIELDS.appointment,
        now,
      );
    case 'scale':
      return merge3(
        base?.kind === 'scale' ? base : null,
        local,
        remote as RecordPayload<ScaleResultData, 'scale'>,
        LONG_TEXT_FIELDS.scale,
        now,
      );
    case 'document':
      return merge3(
        base?.kind === 'document' ? base : null,
        local,
        remote as RecordPayload<DocumentData, 'document'>,
        LONG_TEXT_FIELDS.document,
        now,
      );
    case 'receipt':
      return merge3(
        base?.kind === 'receipt' ? base : null,
        local,
        remote as ReceiptRecord,
        LONG_TEXT_FIELDS.receipt,
        now,
      );
  }
}

interface PendingChange {
  source: RecordRow;
  change: Change;
}

export function* pushBatches(rows: PendingChange[]) {
  // All wire fields are ASCII (UUIDs, numbers and base64url).
  const overhead = JSON.stringify({ changes: [] }).length;
  let size = overhead;
  let batch: PendingChange[] = [];
  for (const row of rows) {
    const bytes = JSON.stringify(row.change).length + 1;
    if (batch.length === 200 || size + bytes >= 30 * 1024 * 1024) {
      yield batch;
      batch = [];
      size = overhead;
    }
    batch.push(row);
    size += bytes;
  }
  if (batch.length) yield batch;
}

export function createSyncEngine() {
  return new SyncEngine({
    api,
    localDb,
    vault,
    entities: useEntities,
    hlc: vault.hlc,
    afterSync: () => reconcileOrphanBlobs(),
  });
}

export class SyncEngine {
  private readonly epoch: number;
  private readonly owner: string;
  private stopped = false;
  private running = false;
  private reconciling = false;
  private afterSyncDone = false;
  private timer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private cleanup?: () => void;
  private refreshVersion = 0;
  private refreshSettled: Promise<void> = Promise.resolve();
  private displayed = new Map<string, string | null>();

  constructor(private readonly deps: Dependencies) {
    const { userId, epoch } = deps.vault;
    if (!userId) throw Error('locked');
    this.owner = userId;
    this.epoch = epoch;
  }

  private active() {
    const { vault } = this.deps;
    return (
      !this.stopped &&
      vault.isUnlocked() &&
      vault.userId === this.owner &&
      vault.epoch === this.epoch
    );
  }

  start() {
    if (this.cleanup || !this.active()) return;
    useSyncStatus.setState(useSyncStatus.getInitialState(), true);
    const kick = () => this.syncSoon();
    let offEvents: (() => void) | undefined;
    const closeEvents = () => {
      offEvents?.();
      offEvents = undefined;
    };
    const disconnect = () => {
      closeEvents();
      if (this.active()) useSyncStatus.setState({ state: 'offline', error: undefined });
    };
    const run = () => {
      if (!this.active()) return;
      if (globalThis.navigator?.onLine === false) return disconnect();
      // Reopen one stream on reconnect. While online a dropped stream may mean
      // a revoked session or a deleted account, so check the server promptly.
      // If it was only down, the next run opens the stream again.
      offEvents ??= this.deps.api.events(kick, () => {
        closeEvents();
        kick();
      });
      if (this.running) kick();
      else void this.syncNow('background');
    };
    const offLock = this.deps.vault.onLock(() => this.stop());
    const interval = setInterval(run, 60000);
    globalThis.window?.addEventListener('focus', run);
    globalThis.window?.addEventListener('online', run);
    globalThis.window?.addEventListener('offline', disconnect);
    setSyncKick(
      () => {
        if (!this.reconciling) this.syncSoon();
      },
      () => this.syncNow(),
    );
    // IndexedDB is shared. Other tabs can advance the cursor without this
    // tab ever receiving those records in its own pull.
    const subscription = liveQuery(() => this.readReplica()).subscribe({
      next: (rows) => void this.refresh(rows).catch(() => this.fail()),
      error: () => this.fail(),
    });
    this.cleanup = () => {
      closeEvents();
      offLock();
      subscription.unsubscribe();
      clearInterval(interval);
      globalThis.window?.removeEventListener('focus', run);
      globalThis.window?.removeEventListener('online', run);
      globalThis.window?.removeEventListener('offline', disconnect);
      setSyncKick(() => {});
    };
    run();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearTimeout(this.timer);
    clearTimeout(this.retryTimer);
    this.cleanup?.();
    this.cleanup = undefined;
  }

  syncSoon() {
    if (!this.active()) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.running) this.syncSoon();
      else void this.syncNow('background');
    }, 1000);
  }

  async syncNow(trigger: 'manual' | 'background' = 'manual'): Promise<void> {
    if (!this.active() || this.running) return;
    this.running = true;
    try {
      const locks = globalThis.navigator?.locks;
      if (locks)
        await locks.request('terafolio-sync', { ifAvailable: true }, async (lock) => {
          if (lock) await this.run(trigger);
        });
      else await this.run(trigger);
    } catch (error) {
      this.fail(error);
    } finally {
      this.running = false;
    }
  }

  private fail(error?: unknown) {
    if (!this.active()) return;
    if (error instanceof NetworkError)
      useSyncStatus.setState({ state: 'offline', error: undefined });
    else useSyncStatus.setState({ state: 'error', error: t.sync.error });
    if (error instanceof ApiError && error.code === 'unauthorized') {
      globalThis.window?.dispatchEvent(new Event('tf-unauthorized'));
      return;
    }
    if (error instanceof ApiError && error.code === 'account_deleted') {
      globalThis.window?.dispatchEvent(new Event('tf-account-deleted'));
      return;
    }
    this.retryLater();
  }

  /** A passing failure heals in seconds instead of waiting for the next minute's refresh. */
  private retryLater() {
    if (!this.cleanup || !this.active() || globalThis.navigator?.onLine === false) return;
    clearTimeout(this.retryTimer);
    const delay = Math.min(3000 * 2 ** this.failures++, 48000);
    this.retryTimer = setTimeout(() => {
      if (!this.running) void this.syncNow('background');
    }, delay);
  }

  private async owned<T>(mode: 'r' | 'rw', work: () => Promise<T>) {
    const db = this.deps.localDb;
    return db.transaction(mode, db.meta, db.records, async () => {
      const [user, device] = await db.meta.bulkGet(['userId', 'deviceId']);
      if (
        !this.active() ||
        user?.value !== this.owner ||
        device?.value !== this.deps.vault.deviceId
      ) {
        this.stop();
        throw Error('expired');
      }
      const result = await work();
      if (!this.active()) throw Error('expired');
      return result;
    });
  }

  private observe(payload: Payload) {
    const { hlc } = this.deps;
    for (const stamp of Object.values(payload.fields)) hlc.observe(stamp);
    if (payload.deletedHlc) hlc.observe(payload.deletedHlc);
    for (const conflict of payload.conflicts) hlc.observe(conflict.hlc);
    if (payload.kind === 'appointment') {
      for (const override of Object.values(payload.data.overrides)) {
        hlc.observe(override.hlc);
      }
    }
  }

  private readReplica() {
    return this.owned('r', () => this.deps.localDb.records.toArray());
  }

  private refresh(rows: RecordRow[]): Promise<void> {
    const work = this.doRefresh(rows);
    this.refreshSettled = work.catch(() => {});
    return work;
  }

  private async awaitLatestRefresh(): Promise<void> {
    for (;;) {
      const current = this.refreshSettled;
      await current;
      if (current === this.refreshSettled) return;
    }
  }

  private async doRefresh(rows: RecordRow[]) {
    const version = ++this.refreshVersion;
    const { entities, vault, localDb: db } = this.deps;
    const previous = entities.getState().records;
    const updates = new Map<string, { payload: Payload | null; iv: string | null }>();
    for (const row of rows) {
      if (!this.active() || version !== this.refreshVersion) return;
      const iv = row.deleted ? null : (row.env?.iv ?? null);
      if (this.displayed.get(row.id) === iv) continue;
      const payload = row.env && !row.deleted ? await vault.decrypt(row.id, row.env) : null;
      updates.set(row.id, { payload, iv });
    }
    // A save can finish during decryption, clearing saveQueue.has(id)
    // before this snapshot would replace the newer in-memory edit.
    const latest = await this.owned('r', () => db.records.bulkGet([...updates.keys()]));
    if (!this.active() || version !== this.refreshVersion) return;
    const records = new Map(entities.getState().records);
    let changed = false;
    for (const row of latest) {
      if (!row) continue;
      const id = row.id;
      const update = updates.get(id);
      if (!update || update.iv !== (row.deleted ? null : (row.env?.iv ?? null))) continue;
      const { payload, iv } = update;
      if (payload) this.observe(payload);
      if (saveQueue.has(id) || records.get(id) !== previous.get(id)) continue;
      this.displayed.set(id, iv);
      changed = true;
      if (payload) records.set(id, payload);
      else records.delete(id);
    }
    if (changed) entities.setState({ records });
    useSyncStatus.setState({ pending: rows.filter((r) => r.dirty).length });
  }

  private async run(trigger: 'manual' | 'background') {
    const { localDb: db, api } = this.deps;
    const headers = { 'X-Terafolio-User': this.owner };
    let since = await this.owned('r', async () =>
      Number((await db.meta.get('lastSeq'))?.value ?? 0),
    );
    if (!this.active()) return;
    // Queued work can fire after the offline event. A deliberate retry
    // still reaches the server because the browser's network hint can be stale.
    if (trigger === 'background' && globalThis.navigator?.onLine === false) {
      useSyncStatus.setState({ state: 'offline', error: undefined });
      await this.refresh(await this.readReplica());
      await this.awaitLatestRefresh();
      return;
    }
    useSyncStatus.setState({ state: 'syncing', error: undefined });
    try {
      for (;;) {
        const page = await api.get(
          '/sync/pull?since=' + since + '&limit=500',
          PullResponse,
          headers,
        );
        if (page.hasMore && page.lastSeq <= since) throw Error('invalid cursor');
        for (const row of page.records) await this.accept(row);
        // Never move another tab's cursor backwards.
        await this.owned('rw', async () => {
          const current = Number((await db.meta.get('lastSeq'))?.value ?? 0);
          if (page.lastSeq > current) await db.meta.put({ key: 'lastSeq', value: page.lastSeq });
        });
        if (!page.hasMore) break;
        since = page.lastSeq;
      }
      if (this.active()) {
        await this.refresh(await this.readReplica());
        await this.awaitLatestRefresh();
      }
      if (this.active()) await this.reconcile(headers);
      const dirty = await this.owned('r', () => db.records.where('dirty').equals(1).toArray());
      const oversized = await this.push(dirty);
      if (this.active()) {
        useSyncStatus.setState({ oversized });
        if (oversized) {
          useSyncStatus.setState({ state: 'error', error: t.sync.oversized });
          return;
        }
      }
    } finally {
      if (this.active()) await this.refresh(await this.readReplica());
    }
    this.failures = 0;
    clearTimeout(this.retryTimer);
    if (this.active()) useSyncStatus.setState({ state: 'idle', lastSyncAt: Date.now() });
    if (this.active() && !this.afterSyncDone && this.deps.afterSync) {
      const pending = await this.owned('r', () =>
        this.deps.localDb.records.where('dirty').equals(1).count(),
      );
      if (pending === 0 && this.active()) {
        this.afterSyncDone = true;
        // Housekeeping must never turn a good sync into an error.
        void this.deps.afterSync().catch(() => {});
      }
    }
  }

  private async reconcile(headers: Record<string, string>) {
    this.reconciling = true;
    try {
      if (
        this.deps.entities === useEntities &&
        this.deps.localDb === localDb &&
        this.deps.vault === vault &&
        this.deps.hlc === vault.hlc
      ) {
        await reconcileProvisionals(this.deps.api, headers, {
          isActive: () => this.active(),
          skipOnlineCheck: true,
          throwOnNetworkError: true,
        });
        return;
      }
      const touched = new Set<string>();
      const { entities, hlc, vault: depVault, localDb: db } = this.deps;
      await reconcileProvisionals(this.deps.api, headers, {
        isActive: () => this.active(),
        skipOnlineCheck: true,
        throwOnNetworkError: true,
        getState: () => entities.getState(),
        put: (kind, id, patch) => {
          const prev = entities.getState().records.get(id);
          if (!prev || prev.kind !== kind) return;
          const prevData = prev.data as Record<string, unknown>;
          const nextData: Record<string, unknown> = { ...prevData };
          const fields = { ...prev.fields };
          for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
            if (value === undefined) continue;
            if (prevData[key] !== value) fields[key] = hlc.tick();
            nextData[key] = value;
          }
          const record = {
            ...prev,
            data: nextData,
            fields,
            updatedAt: Date.now(),
          } as Payload;
          const records = new Map(entities.getState().records);
          records.set(id, record);
          entities.setState({ records });
          touched.add(id);
        },
        flush: async () => {
          for (const id of touched) {
            if (!this.active()) return;
            const record = entities.getState().records.get(id);
            if (!record) continue;
            const env = await depVault.encrypt(id, record);
            await this.owned('rw', async () => {
              const prev = await db.records.get(id);
              await db.records.put({
                id,
                seq: prev?.seq ?? 0,
                dirty: 1,
                env,
                deleted: !!record.deletedHlc,
                baseEnv: prev?.dirty ? prev.baseEnv : (prev?.env ?? null),
                baseSeq: prev?.dirty ? prev.baseSeq : (prev?.seq ?? 0),
                baseDeleted: prev?.dirty ? prev.baseDeleted : (prev?.deleted ?? false),
              });
            });
          }
          touched.clear();
        },
      });
    } finally {
      this.reconciling = false;
    }
  }

  private async accept(remote: PullRecord) {
    const { vault, localDb: db } = this.deps;
    const { id, seq, envelope, deleted } = remote;
    if (!this.active() || deleted !== (envelope === null)) throw Error('invalid record');
    const incoming = envelope ? await vault.decrypt(id, envelope) : null;
    await this.owned('rw', async () => {
      const row = await db.records.get(id);
      if (incoming) this.observe(incoming);
      if (row && seq > 0 && seq <= (row.dirty ? row.baseSeq : row.seq)) return;
      if (!row?.dirty) {
        await db.records.put({
          id,
          seq,
          env: envelope,
          deleted,
          dirty: 0,
          baseEnv: null,
          baseSeq: seq,
          baseDeleted: deleted,
        });
        return;
      }
      let env = row.env;
      let removed = row.deleted;
      // The protocol sends a bare tombstone without an HLC. In the absence
      // of a comparable clock, preserve an unsynced local edit.
      if (incoming && env) {
        const local = await Dexie.waitFor(vault.decrypt(id, env));
        const base = row.baseEnv ? await Dexie.waitFor(vault.decrypt(id, row.baseEnv)) : null;
        let merged = mergePayload(base, local, incoming, Date.now());
        if (
          local.kind === 'session' &&
          local.deletedHlc &&
          canDiscardDraft(local, local.data.paymentAmount) &&
          incoming.kind === 'session' &&
          !canDiscardDraft(incoming, local.data.paymentAmount)
        ) {
          merged = incoming;
        }
        env = await Dexie.waitFor(vault.encrypt(id, merged));
        removed = !!merged.deletedHlc;
      } else if (deleted && env && !removed) {
        const local = await Dexie.waitFor(vault.decrypt(id, env));
        if (local.kind === 'session') {
          const provisional = provisionalAfterDeletion(local, this.deps.hlc.tick());
          env = await Dexie.waitFor(vault.encrypt(id, provisional));
        }
      }
      await db.records.put({
        ...row,
        seq,
        env,
        deleted: removed,
        baseEnv: envelope,
        baseSeq: seq,
        baseDeleted: deleted,
      });
    });
  }

  private async push(batch: RecordRow[]) {
    const { api, localDb: db } = this.deps;
    let oversized = false;
    for (let round = 0; round < 3; round++) {
      if (!this.active()) return oversized;
      const ready: PendingChange[] = [];
      for (const source of batch) {
        const { id, baseSeq, deleted, baseDeleted } = source;
        let envelope = deleted ? null : source.env;
        if (envelope && (baseDeleted || envelope.ct.length > MAX_ENVELOPE_CT_LENGTH)) {
          const record = await this.deps.vault.decrypt(id, envelope);
          if (baseDeleted && record.kind === 'session' && record.data.protocolProvisional) {
            this.syncSoon();
            continue;
          }
          if (envelope.ct.length > MAX_ENVELOPE_CT_LENGTH) {
            envelope = await this.deps.vault.compressForSync(id, record);
            if (!envelope || envelope.ct.length > MAX_ENVELOPE_CT_LENGTH) {
              oversized = true;
              if (this.active()) useSyncStatus.setState({ oversized });
              continue;
            }
          }
        }
        ready.push({ source, change: { id, baseSeq, envelope, deleted } });
      }
      const conflicts: string[] = [];
      for (const group of pushBatches(ready)) {
        if (!this.active()) return oversized;
        const changes = group.map(({ change }) => change);
        const { results } = await api.post('/sync/push', { changes }, PushResponse, {
          'X-Terafolio-User': this.owner,
        });
        // Compare the local IV even if compression used a fresh IV on the wire.
        const sent = new Map(group.map(({ source }) => [source.id, source]));
        for (const result of results) {
          const { id } = result;
          const source = sent.get(id);
          if (!source) throw Error('invalid acknowledgement');
          sent.delete(id);
          if (result.status === 'conflict') {
            await this.accept({ id, ...result.current });
            conflicts.push(id);
            continue;
          }
          await this.owned('rw', async () => {
            const row = await db.records.get(id);
            if (!row?.dirty || row.baseSeq !== source.baseSeq) return;
            const unchanged = row.env?.iv === source.env?.iv && row.deleted === source.deleted;
            await db.records.update(id, {
              seq: result.seq,
              baseSeq: result.seq,
              baseDeleted: source.deleted,
              dirty: unchanged ? 0 : 1,
              baseEnv: unchanged || source.deleted ? null : source.env,
            });
            // A gap indicates an intervening write that still needs a pull.
            const cursor = Number((await db.meta.get('lastSeq'))?.value ?? 0);
            if (result.seq === cursor + 1) await db.meta.put({ key: 'lastSeq', value: result.seq });
          });
        }
        if (sent.size) throw Error('missing acknowledgement');
      }
      if (!conflicts.length) return oversized;

      batch = await this.owned('r', async () =>
        (await db.records.bulkGet(conflicts)).filter((row): row is RecordRow => !!row?.dirty),
      );
      if (!batch.length) return oversized;
    }
    throw Error('conflict');
  }
}
