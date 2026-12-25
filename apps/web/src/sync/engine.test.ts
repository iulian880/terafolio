import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createStore } from 'zustand';
import {
  CLIENT_DEFAULTS,
  MAX_ENVELOPE_CT_LENGTH,
  PROFILE_DEFAULTS,
  PROFILE_ID as id,
  type ProfileData,
} from '@terafolio/shared';
import { ApiError, api } from '../api/client';
import { LocalDb, localDb, wipeLocal } from '../local/db';
import { selectProfile, useEntities, type Payload } from '../local/entities';
import { createHlc } from '../local/hlc';
import { saveQueue } from '../local/save-queue';
import { vault } from '../local/vault';
import { FakeServer } from '../../test/fake-server';
import { fullHistory, fullMaterials } from '../../test/large-records';
import { createSyncEngine, SyncEngine, pushBatches } from './engine';
import { useSyncStatus } from './status';

let server: FakeServer;
const dbs: LocalDb[] = [];
const engines: SyncEngine[] = [];

beforeEach(async () => {
  server = new FakeServer();
  await vault.unlock({ userId: 'alice', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
});
afterEach(async () => {
  for (const engine of engines.splice(0)) engine.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await vault.lock();
  await wipeLocal();
  await Promise.all(dbs.splice(0).map((db) => db.delete()));
});

async function device(db = new LocalDb(crypto.randomUUID())) {
  if (!dbs.includes(db)) dbs.push(db);
  await db.meta.bulkPut([
    { key: 'userId', value: 'alice' },
    { key: 'deviceId', value: vault.deviceId },
  ]);
  const hlc = createHlc(db.name, () => 1);
  const entities = createStore(() => ({ records: new Map<string, Payload>() }));
  const engine = new SyncEngine({ api: server, localDb: db, vault, entities, hlc });
  engines.push(engine);
  const profile = () => {
    const record = entities.getState().records.get(id);
    return record?.kind === 'profile' ? record.data : undefined;
  };
  const row = () => db.records.get(id);
  async function edit(patch: Partial<ProfileData>) {
    const prev = await row();
    const prior = prev?.env && (await vault.decrypt(id, prev.env));
    const fields = { ...prior?.fields };
    for (const key of Object.keys(patch)) fields[key] = hlc.tick();
    const payload: Payload = {
      kind: 'profile',
      id,
      data: {
        ...PROFILE_DEFAULTS,
        ...(prior?.kind === 'profile' ? prior.data : undefined),
        ...patch,
      },
      fields,
      deletedHlc: null,
      createdAt: 1,
      updatedAt: 2,
      conflicts: [],
    };
    await db.records.put({
      id,
      seq: prev?.seq ?? 0,
      env: await vault.encrypt(id, payload),
      dirty: 1,
      deleted: false,
      baseEnv: prev?.dirty ? prev.baseEnv : (prev?.env ?? null),
      baseSeq: prev?.dirty ? prev.baseSeq : (prev?.seq ?? 0),
      baseDeleted: false,
    });
    entities.setState({ records: new Map([[id, payload]]) });
  }
  return { db, hlc, engine, edit, profile, row, sync: () => engine.syncNow() };
}

it('preserves independent offline field edits on both devices and observes remote clocks', async () => {
  const a = await device(),
    b = await device();
  await a.edit({ therapistName: 'initial' });
  await a.sync();
  await b.sync();
  await a.edit({ therapistName: 'A' });
  await b.edit({ practiceName: 'B' });
  await a.sync();
  await b.sync();
  await a.sync();
  expect(a.profile()).toMatchObject({ therapistName: 'A', practiceName: 'B' });
  expect(b.profile()).toEqual(a.profile());
  expect(a.hlc.tick().slice(16, 21)).toBe('00002');
});

it('resolves concurrent creations of the same field by HLC', async () => {
  const a = await device(),
    b = await device();
  await a.edit({ therapistName: 'A' });
  b.hlc.tick();
  await b.edit({ therapistName: 'B' });
  await b.sync();
  await a.sync();
  await b.sync();
  expect(a.profile()?.therapistName).toBe('B');
  expect(b.profile()).toEqual(a.profile());
});

it('merges and re-pushes on conflict within the same call', async () => {
  // Separate devices do not share the Node process's LockManager.
  vi.stubGlobal('navigator', {});
  const a = await device(),
    b = await device();
  await a.edit({ therapistName: 'A' });
  await b.edit({ practiceName: 'B' });
  server.beforePush = async () => {
    server.beforePush = undefined;
    await b.sync();
  };
  await a.sync();
  expect(a.profile()).toMatchObject({ therapistName: 'A', practiceName: 'B' });
  expect(await a.row()).toMatchObject({ seq: 2, dirty: 0, baseEnv: null });
  expect(server.pushes).toHaveLength(3);
});

it('leaves the merged record pending after three consecutive conflicts', async () => {
  const a = await device();
  await a.edit({ therapistName: 'A' });
  const remote = await a.row();
  server.beforePush = async () => {
    server.records.set(id, {
      id,
      seq: ++server.lastSeq,
      envelope: remote?.env ?? null,
      deleted: false,
    });
  };
  await a.sync();
  expect(server.pushes).toEqual([1, 1, 1]);
  expect(await a.row()).toMatchObject({ baseSeq: 3, dirty: 1 });
  expect(useSyncStatus.getState()).toMatchObject({ state: 'error', pending: 1 });
});

it('rejects a late push acknowledgement after a local account switch', async () => {
  const a = await device();
  await a.edit({ therapistName: 'A' });
  const original = await a.row();
  server.afterPush = async () => {
    await a.db.meta.put({ key: 'userId', value: 'bob' });
  };
  await a.sync();
  expect(await a.row()).toEqual(original);
});

it('propagates the owner to both HTTP requests', async () => {
  const engine = createSyncEngine();
  engines.push(engine);
  useEntities.getState().put('profile', id, { practiceName: 'A' });
  await saveQueue.flush();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ records: [], lastSeq: 0, hasMore: false }))
    .mockResolvedValueOnce(Response.json({ results: [{ id, status: 'ok', seq: 1 }] }));
  vi.stubGlobal('fetch', fetch);
  await engine.syncNow();
  expect(fetch).toHaveBeenNthCalledWith(
    1,
    '/api/sync/pull?since=0&limit=500',
    expect.objectContaining({ headers: { 'X-Terafolio-User': 'alice', 'X-DC-User': 'alice' } }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/sync/push',
    expect.objectContaining({
      headers: {
        'X-Terafolio-User': 'alice',
        'X-DC-User': 'alice',
        'Content-Type': 'application/json',
      },
    }),
  );
});

it('keeps unsynced rows pending while offline, then retries', async () => {
  const a = await device();
  await a.edit({ practiceName: 'A' });
  server.offline = true;
  await a.sync();
  expect(useSyncStatus.getState()).toMatchObject({ state: 'offline', pending: 1 });
  expect((await a.row())?.dirty).toBe(1);
  server.offline = false;
  await a.sync();
  expect((await a.db.meta.get('lastSeq'))?.value).toBe(1);
  expect(useSyncStatus.getState()).toMatchObject({
    state: 'idle',
    pending: 0,
    lastSyncAt: expect.any(Number),
  });
});

it('waits for connectivity before streaming or pulling, then resumes without duplicate listeners', async () => {
  const win = new EventTarget();
  const network = { onLine: false };
  vi.stubGlobal('window', win);
  vi.stubGlobal('navigator', network);
  const a = await device();
  const events = vi.spyOn(server, 'events');
  await a.edit({ practiceName: 'Local' });
  a.engine.start();
  win.dispatchEvent(new Event('focus'));
  await a.engine.syncNow('background');
  expect(events).not.toHaveBeenCalled();
  expect(server.pulls).toEqual([]);
  await vi.waitFor(() =>
    expect(useSyncStatus.getState()).toMatchObject({ state: 'offline', pending: 1 }),
  );
  network.onLine = true;
  win.dispatchEvent(new Event('online'));
  win.dispatchEvent(new Event('focus'));
  await vi.waitFor(() =>
    expect(useSyncStatus.getState()).toMatchObject({ state: 'idle', pending: 0 }),
  );
  expect(events).toHaveBeenCalledOnce();
  expect(server.pushes).toEqual([1]);
  network.onLine = false;
  win.dispatchEvent(new Event('offline'));
  expect(server.subscribers.size).toBe(0);
  expect(useSyncStatus.getState().state).toBe('offline');
  network.onLine = true;
  win.dispatchEvent(new Event('online'));
  await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe('idle'));
  expect(events).toHaveBeenCalledTimes(2);
  a.engine.stop();
  win.dispatchEvent(new Event('online'));
  expect(server.subscribers.size).toBe(0);
});

it('recovers by itself shortly after a passing failure, waiting longer each time', async () => {
  const a = await device();
  let failures = 2;
  server.afterPull = async () => {
    if (failures-- > 0) throw Error('storage hiccup');
  };
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  a.engine.start();
  await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe('error'));
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(server.pulls).toHaveLength(2));
  await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe('error'));
  await vi.advanceTimersByTimeAsync(3000);
  expect(server.pulls).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe('idle'));
  expect(server.pulls).toHaveLength(3);
});

it('coalesces repeated events and reschedules an event received during a slow pull', async () => {
  const a = await device();
  const waiting = Promise.withResolvers<undefined>();
  const started = Promise.withResolvers<undefined>();
  server.afterPull = async () => {
    started.resolve(undefined);
    await waiting.promise;
  };
  a.engine.start();
  await started.promise;
  const [changed] = server.subscribers;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  changed?.(1);
  changed?.(2);
  await vi.advanceTimersByTimeAsync(1000);
  expect(server.pulls).toEqual([0]);
  waiting.resolve(undefined);
  await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe('idle'));
  await vi.advanceTimersByTimeAsync(1000);
  await vi.waitFor(() => expect(server.pulls).toEqual([0, 0]));
});

it('syncs at once when the live stream drops, so a revoked or deleted account is noticed', async () => {
  const a = await device();
  a.engine.start();
  await vi.waitFor(() => expect(server.pulls).toEqual([0]));
  await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe('idle'));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  for (const lost of server.lostSubscribers) lost();
  await vi.advanceTimersByTimeAsync(1000);
  await vi.waitFor(() => expect(server.pulls).toHaveLength(2));
});

it('opens the live stream again after the server was down', async () => {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  const a = await device();
  const events = vi.spyOn(server, 'events');
  a.engine.start();
  await vi.waitFor(() => expect(useSyncStatus.getState().state).toBe('idle'));
  win.dispatchEvent(new Event('focus'));
  expect(events).toHaveBeenCalledOnce();
  for (const lost of server.lostSubscribers) lost();
  win.dispatchEvent(new Event('focus'));
  expect(events).toHaveBeenCalledTimes(2);
  expect(server.subscribers.size).toBe(1);
});

it('uses a non-blocking lock and refreshes the other tab from IndexedDB', async () => {
  let busy = false;
  const request = vi.fn(
    async (_name: string, _options: unknown, run: (lock: unknown) => Promise<void>) => {
      if (busy) return run(null);
      busy = true;
      try {
        await run({});
      } finally {
        busy = false;
      }
    },
  );
  vi.stubGlobal('navigator', { locks: { request } });
  const a = await device(),
    b = await device(a.db);
  b.engine.start();
  await vi.waitFor(() => expect(server.pulls).toHaveLength(1));
  await vi.waitFor(() => expect(busy).toBe(false));
  await a.edit({ practiceName: 'A' });
  await Promise.all([a.sync(), b.sync()]);
  expect(request).toHaveBeenCalledWith(
    'terafolio-sync',
    { ifAvailable: true },
    expect.any(Function),
  );
  expect(server.pushes).toEqual([1]);
  expect(server.pulls).toHaveLength(2);
  await vi.waitFor(() => expect(b.profile()?.practiceName).toBe('A'));
});

it('paginates pulls, sends tombstones in batches of 200, and never skips an intervening change', async () => {
  const a = await device();
  const tombstone = () => {
    const key = crypto.randomUUID();
    server.records.set(key, { id: key, seq: ++server.lastSeq, envelope: null, deleted: true });
    return key;
  };
  tombstone();
  tombstone();
  tombstone();
  server.pageSize = 2;
  await a.db.records.bulkPut(
    Array.from({ length: 201 }, () => ({
      id: crypto.randomUUID(),
      env: null,
      seq: 0,
      deleted: true,
      dirty: 1 as const,
      baseSeq: 0,
      baseDeleted: false,
      baseEnv: null,
    })),
  );
  let intervening = '';
  server.beforePush = async () => {
    server.beforePush = undefined;
    intervening = tombstone();
  };
  await a.sync();
  expect(server.pulls).toEqual([0, 2]);
  expect(server.pushes).toEqual([200, 1]);
  server.pageSize = 500;
  await a.sync();
  expect(await a.db.records.get(intervening)).toMatchObject({ deleted: true, dirty: 0 });
});

it('keeps a local write made while its previous value was being pushed', async () => {
  const a = await device();
  await a.edit({ therapistName: 'before' });
  const before = await a.row();
  server.afterPush = async () => {
    server.afterPush = undefined;
    await a.edit({ therapistName: 'after' });
  };
  await a.sync();
  expect(await a.row()).toMatchObject({ dirty: 1, baseSeq: 1, baseEnv: before?.env });
  await a.sync();
  const b = await device();
  await b.sync();
  expect(b.profile()?.therapistName).toBe('after');
});

it.each(['stop', 'switch', 'lock', 'reunlock', 'replica reset'])(
  'ignores a pull after %s',
  async (action) => {
    const a = await device(),
      b = await device();
    await a.edit({ practiceName: 'A' });
    await a.sync();
    server.afterPull = async () => {
      if (action === 'stop') b.engine.stop();
      else if (action === 'switch') await b.db.meta.put({ key: 'userId', value: 'bob' });
      else if (action === 'replica reset')
        await b.db.meta.put({ key: 'deviceId', value: crypto.randomUUID() });
      else {
        await vault.lock();
        if (action === 'reunlock')
          await vault.unlock({
            userId: 'alice',
            dekRaw: crypto.getRandomValues(new Uint8Array(32)),
          });
      }
    };
    await b.sync();
    expect(b.profile()).toBeUndefined();
    expect(await b.row()).toBeUndefined();
    expect(await b.db.meta.get('lastSeq')).toBeUndefined();
  },
);

it('preserves edits pending in the real save queue and sends the expected account on both requests', async () => {
  const a = await device();
  await a.edit({ practiceName: 'remote' });
  await a.sync();
  await localDb.meta.put({ key: 'userId', value: 'alice' });
  const engine = createSyncEngine();
  engines.push(engine);
  const get = vi.spyOn(api, 'get').mockImplementation(server.get.bind(server));
  const post = vi.spyOn(api, 'post').mockImplementation(server.post.bind(server));
  useEntities.getState().put('profile', id, { therapistName: 'local' });
  await engine.syncNow();
  expect(selectProfile(useEntities.getState()).therapistName).toBe('local');
  await saveQueue.flush();
  await engine.syncNow();
  expect(get).toHaveBeenCalledWith(expect.any(String), expect.anything(), {
    'X-Terafolio-User': 'alice',
  });
  expect(post).toHaveBeenCalledWith('/sync/push', expect.anything(), expect.anything(), {
    'X-Terafolio-User': 'alice',
  });
  await a.sync();
  expect(a.profile()).toMatchObject({ practiceName: 'remote', therapistName: 'local' });
});

it('reports unauthorized once and ignores a stale event callback after stop', async () => {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  const handler = vi.fn();
  win.addEventListener('tf-unauthorized', handler);
  const a = await device();
  const get = vi.spyOn(server, 'get').mockRejectedValue(new ApiError(401, 'unauthorized'));
  a.engine.start();
  const [callback] = server.subscribers;
  await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());
  a.engine.stop();
  vi.useFakeTimers();
  callback?.(100);
  await vi.advanceTimersByTimeAsync(61000);
  expect(get).toHaveBeenCalledOnce();
  expect(server.subscribers.size).toBe(0);
});

it('bounds push batches by JSON wire size and count', async () => {
  const a = await device();
  await a.edit({ therapistName: 'A' });
  const source = await a.row();
  if (!source?.env) throw Error('missing profile');
  const change = { id, baseSeq: 0, deleted: false, envelope: source.env };
  const small = { source, change };
  expect([...pushBatches(Array(201).fill(small))].map((group) => group.length)).toEqual([200, 1]);
  const envelope = { ...source.env, ct: 'a'.repeat(MAX_ENVELOPE_CT_LENGTH) };
  const groups = [...pushBatches(Array(121).fill({ source, change: { ...change, envelope } }))];
  expect(groups.map((group) => group.length)).toEqual([119, 2]);
  for (const group of groups)
    expect(JSON.stringify({ changes: group.map((row) => row.change) }).length).toBeLessThan(
      30 * 1024 * 1024,
    );
});

it('syncs large dossiers and profiles and preserves both versions of a conflicting note', async () => {
  const a = await device();
  const b = await device();
  const clientId = crypto.randomUUID();
  const noteHistory = fullHistory();
  const materials = fullMaterials();
  await a.edit({ materials });
  expect((await a.row())?.env?.ct.length).toBeGreaterThan(MAX_ENVELOPE_CT_LENGTH);
  async function editNotes(d: typeof a, notes: string) {
    const prev = await d.db.records.get(clientId);
    const env = await vault.encrypt(clientId, {
      kind: 'client',
      id: clientId,
      fields: { notes: d.hlc.tick() },
      deletedHlc: null,
      conflicts: [],
      createdAt: 1,
      updatedAt: 2,
      data: {
        ...CLIENT_DEFAULTS,
        number: 1,
        numberProvisional: false,
        code: 'AA',
        startDate: '2026-03-01',
        noteHistory,
        notes,
        worksheet: 'ș'.repeat(16_000),
      },
    });
    expect(env.ct.length).toBeGreaterThan(MAX_ENVELOPE_CT_LENGTH);
    await d.db.records.put({
      id: clientId,
      env,
      dirty: 1,
      deleted: false,
      seq: prev?.seq ?? 0,
      baseEnv: prev?.env ?? null,
      baseSeq: prev?.seq ?? 0,
      baseDeleted: false,
    });
  }
  await editNotes(a, 'Inițial');
  await a.sync();
  await b.sync();
  expect(b.profile()?.materials).toEqual(materials);
  const left = 'ă'.repeat(20_000);
  const right = 'ț'.repeat(20_000);
  await editNotes(a, left);
  await editNotes(b, right);
  await a.sync();
  await b.sync();
  await a.sync();
  const envelope = server.records.get(clientId)?.envelope;
  if (!envelope) throw Error('missing dossier');
  expect(envelope.ct.length).toBeLessThan(MAX_ENVELOPE_CT_LENGTH);
  const record = await vault.decrypt(clientId, envelope);
  if (record.kind !== 'client') throw Error('unexpected record');
  expect(record.data.noteHistory).toEqual(noteHistory);
  expect(record.conflicts).toHaveLength(1);
  expect(new Set([record.data.notes, record.conflicts[0]?.value])).toEqual(new Set([left, right]));
  for (const d of [a, b]) {
    const row = await d.db.records.get(clientId);
    if (!row?.env) throw Error('missing local dossier');
    expect(row.dirty).toBe(0);
    expect(await vault.decrypt(clientId, row.env)).toEqual(record);
  }
});

it('keeps unsyncable data locally, pushes unrelated changes and retries with encrypted gzip', async () => {
  const a = await device();
  await a.edit({ therapistName: 'A' });
  const sessionId = crypto.randomUUID();
  const text = 'ș'.repeat(20000);
  const answers = { date: '2026-03-01', q1: text, q2: text, q3: text, q4: '', q5: '' };
  const session: Payload = {
    kind: 'session',
    id: sessionId,
    fields: {},
    conflicts: [],
    createdAt: 1,
    updatedAt: 2,
    deletedHlc: null,
    data: {
      ...answers,
      clientId: crypto.randomUUID(),
      protocolNo: 1,
      protocolProvisional: false,
      sessionNo: 1,
      durationMin: 50,
      therapistName: '',
      clientLabel: '',
      status: 'finalizata',
      finalizedAt: 1,
      editedAfterFinalizeAt: 2,
      revisions: Array.from({ length: 12 }, (_, i) => ({
        ...answers,
        id: crypto.randomUUID(),
        savedAt: i + 1,
        deviceId: 'test',
      })),
      supervision: false,
      paymentStatus: 'neplatita',
      paymentMethod: null,
      paymentAmount: 0,
      appointmentId: null,
    },
  };
  const env = await vault.encrypt(sessionId, session);
  expect(env.ct.length).toBeGreaterThan(MAX_ENVELOPE_CT_LENGTH);
  await a.db.records.put({
    id: sessionId,
    env,
    dirty: 1,
    deleted: false,
    seq: 0,
    baseSeq: 0,
    baseEnv: null,
    baseDeleted: false,
  });
  const unavailable = vi.spyOn(vault, 'compressForSync').mockResolvedValueOnce(null);
  await a.sync();
  expect(await a.row()).toMatchObject({ dirty: 0 });
  expect(server.records.get(id)?.envelope).toEqual((await a.row())?.env);
  expect(await a.db.records.get(sessionId)).toMatchObject({ dirty: 1, env });
  expect(useSyncStatus.getState()).toMatchObject({ state: 'error', pending: 1, oversized: true });
  unavailable.mockRestore();
  vi.stubGlobal('CompressionStream', undefined);
  await a.sync();
  expect(useSyncStatus.getState()).toMatchObject({ state: 'idle', pending: 0, oversized: false });
  const envelope = server.records.get(sessionId)?.envelope;
  if (!envelope) throw Error('missing session');
  expect(envelope.ct.length).toBeLessThan(MAX_ENVELOPE_CT_LENGTH);
  expect(await vault.decrypt(sessionId, envelope)).toEqual(session);
  vi.stubGlobal('DecompressionStream', undefined);
  const b = await device();
  await b.sync();
  expect(useSyncStatus.getState().state).toBe('idle');
  expect(b.profile()?.therapistName).toBe('A');
  const received = await b.db.records.get(sessionId);
  if (!received?.env) throw Error('session not pulled');
  expect(received.dirty).toBe(0);
  expect(await vault.decrypt(sessionId, received.env)).toEqual(session);
  await b.edit({ therapistName: 'B' });
  await b.sync();
  await a.sync();
  expect(a.profile()?.therapistName).toBe('B');
  expect(await vault.decrypt(sessionId, env)).toEqual(session);
});

it('runs the after-sync hook once, after the first run that leaves nothing pending', async () => {
  const db = new LocalDb(crypto.randomUUID());
  dbs.push(db);
  await db.meta.bulkPut([
    { key: 'userId', value: 'alice' },
    { key: 'deviceId', value: vault.deviceId },
  ]);
  const hlc = createHlc(db.name, () => 1);
  const entities = createStore(() => ({ records: new Map<string, Payload>() }));
  const afterSync = vi.fn(async () => {});
  const engine = new SyncEngine({ api: server, localDb: db, vault, entities, hlc, afterSync });
  engines.push(engine);
  server.offline = true;
  await engine.syncNow();
  expect(afterSync).not.toHaveBeenCalled();
  server.offline = false;
  await engine.syncNow();
  await engine.syncNow();
  expect(afterSync).toHaveBeenCalledTimes(1);
});
