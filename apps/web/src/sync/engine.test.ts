import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createStore } from 'zustand';
import { PROFILE_DEFAULTS, PROFILE_ID as id, type ProfileData } from '@dc/shared';
import { ApiError, api } from '../api/client';
import { LocalDb, localDb, wipeLocal } from '../local/db';
import { selectProfile, useEntities, type Payload } from '../local/entities';
import { createHlc } from '../local/hlc';
import { saveQueue } from '../local/save-queue';
import { vault } from '../local/vault';
import { FakeServer } from '../../test/fake-server';
import { createSyncEngine, SyncEngine } from './engine';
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
    expect.objectContaining({ headers: { 'X-DC-User': 'alice' } }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/sync/push',
    expect.objectContaining({
      headers: { 'X-DC-User': 'alice', 'Content-Type': 'application/json' },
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
  expect(request).toHaveBeenCalledWith('dc-sync', { ifAvailable: true }, expect.any(Function));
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
  expect(get).toHaveBeenCalledWith(expect.any(String), expect.anything(), { 'X-DC-User': 'alice' });
  expect(post).toHaveBeenCalledWith('/sync/push', expect.anything(), expect.anything(), {
    'X-DC-User': 'alice',
  });
  await a.sync();
  expect(a.profile()).toMatchObject({ practiceName: 'remote', therapistName: 'local' });
});

it('reports unauthorized once and ignores a stale event callback after stop', async () => {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  const handler = vi.fn();
  win.addEventListener('dc-unauthorized', handler);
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
