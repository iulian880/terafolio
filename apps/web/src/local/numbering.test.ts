import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand';
import {
  CLIENT_DEFAULTS,
  CounterNextResponse,
  PROFILE_ID,
  uuid7,
  type ClientData,
  type SessionData,
} from '@terafolio/shared';
import { ApiError, NetworkError, type api } from '../api/client';
import { FakeServer } from '../../test/fake-server';
import { LocalDb, localDb, wipeLocal } from './db';
import {
  selectAllSessions,
  selectClient,
  selectClients,
  selectSession,
  selectSessionsForClient,
  useEntities,
  type ClientRecord,
  type Payload,
  type SessionRecord,
} from './entities';
import { createHlc } from './hlc';
import { saveQueue } from './save-queue';
import { vault } from './vault';
import { SyncEngine } from '../sync/engine';
import { useSyncStatus } from '../sync/status';
import {
  canExportProtocol,
  closeOrDiscardSession,
  createClientRecord,
  createSessionRecord,
  deleteClientCascade,
  reconcileProvisionals,
  todayIsoDate,
} from './numbering';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw Error('Expected defined value');
  return value;
}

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

function makeSessionData(clientId: string, overrides: Partial<SessionData> = {}): SessionData {
  return {
    clientId,
    protocolNo: 1,
    protocolProvisional: false,
    sessionNo: 1,
    date: '2026-04-02',
    durationMin: 50,
    therapistName: 'Ioana Pop',
    clientLabel: '#001 · AB',
    q1: '',
    q2: '',
    q3: '',
    q4: '',
    q5: '',
    status: 'in_lucru',
    finalizedAt: null,
    editedAfterFinalizeAt: null,
    revisions: [],
    supervision: false,
    paymentStatus: 'neplatita',
    paymentMethod: null,
    paymentAmount: 250,
    appointmentId: null,
    ...overrides,
  };
}

describe('numbering — online/provisional offline, sync reconciliation & domain operations', () => {
  let server: FakeServer;
  const engines: SyncEngine[] = [];
  const dbs: LocalDb[] = [];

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

  it('todayIsoDate formats YYYY-MM-DD in Europe/Bucharest timezone', () => {
    // 2026-04-15 21:30 UTC is 2026-04-16 00:30 in Europe/Bucharest (EEST, UTC+3)
    expect(todayIsoDate(new Date('2026-04-15T21:30:00.000Z'))).toBe('2026-04-16');
    // 2026-01-15 22:30 UTC is 2026-01-16 00:30 in Europe/Bucharest (EET, UTC+2)
    expect(todayIsoDate(new Date('2026-01-15T22:30:00.000Z'))).toBe('2026-01-16');
    // Midday UTC is same date
    expect(todayIsoDate(new Date('2026-06-10T12:00:00.000Z'))).toBe('2026-06-10');
  });

  it('creates client online with official number and offline with provisional number', async () => {
    const id1 = await createClientRecord(makeClientInput({ code: '  mp ' }), server);
    const c1 = must(selectClient(useEntities.getState(), id1));
    expect(c1.data.number).toBe(1);
    expect(c1.data.numberProvisional).toBe(false);
    expect(c1.data.code).toBe('MP');

    // NetworkError fallback -> provisional
    server.offline = true;
    const id2 = await createClientRecord(makeClientInput({ code: 'cd' }), server);
    const c2 = must(selectClient(useEntities.getState(), id2));
    expect(c2.data.number).toBe(2);
    expect(c2.data.numberProvisional).toBe(true);
    expect(c2.data.code).toBe('CD');

    // navigator.onLine === false -> skips network call completely
    server.offline = false;
    const postSpy = vi.spyOn(server, 'post');
    vi.stubGlobal('navigator', { onLine: false });
    const id3 = await createClientRecord(makeClientInput({ code: 'ef' }), server);
    const c3 = must(selectClient(useEntities.getState(), id3));
    expect(postSpy).not.toHaveBeenCalled();
    expect(c3.data.number).toBe(3);
    expect(c3.data.numberProvisional).toBe(true);
  });

  it('propagates ApiError on client and session creation instead of falling back to provisional', async () => {
    const failingApi = {
      post: vi.fn().mockRejectedValue(new ApiError(401, 'unauthorized')),
    };
    await expect(createClientRecord(makeClientInput(), failingApi)).rejects.toThrow(ApiError);
    expect(selectClients(useEntities.getState())).toHaveLength(0);

    const clientId = await createClientRecord(makeClientInput(), server);
    await expect(createSessionRecord(clientId, undefined, failingApi)).rejects.toThrow(ApiError);
    expect(selectAllSessions(useEntities.getState())).toHaveLength(0);
  });

  it.each([502, 500])(
    'gives provisional numbers while the server answers %i, as without internet',
    async (status) => {
      const down = { post: vi.fn().mockRejectedValue(new ApiError(status, 'internal')) };
      const clientId = await createClientRecord(makeClientInput(), down);
      expect(selectClient(useEntities.getState(), clientId)?.data).toMatchObject({
        number: 1,
        numberProvisional: true,
      });
      const sessionId = await createSessionRecord(clientId, undefined, down);
      expect(selectSession(useEntities.getState(), sessionId)?.data).toMatchObject({
        protocolNo: 1,
        protocolProvisional: true,
      });
      expect(down.post).toHaveBeenCalledTimes(2);

      // The server is back: the next sync asks for the real numbers.
      const engine = attachSync();
      await saveQueue.flush();
      await engine.syncNow();
      expect(selectClient(useEntities.getState(), clientId)?.data.numberProvisional).toBe(false);
      expect(selectSession(useEntities.getState(), sessionId)?.data.protocolProvisional).toBe(
        false,
      );

      // An empty draft closes even if its number cannot be given back.
      expect(await closeOrDiscardSession(sessionId, down)).toBe('discarded');
      expect(down.post).toHaveBeenLastCalledWith(
        '/counters/protocol/release',
        expect.anything(),
        expect.anything(),
        expect.anything(),
      );
    },
  );

  it('never repeats a number this device holds when the server was restored from an older backup', async () => {
    const numbers = () => selectClients(useEntities.getState()).map((c) => c.data.number);
    const protocols = () => selectAllSessions(useEntities.getState()).map((s) => s.data.protocolNo);
    const clientId = await createClientRecord(makeClientInput({ code: 'AA' }), server);
    await createClientRecord(makeClientInput({ code: 'BB' }), server);
    for (let i = 0; i < 3; i++) await createSessionRecord(clientId, undefined, server);

    // Written while the server was down, then the server is back with yesterday's counters.
    server.offline = true;
    const offlineClient = await createClientRecord(makeClientInput({ code: 'CC' }), server);
    const offlineSession = await createSessionRecord(offlineClient, undefined, server);
    server.offline = false;
    server.counters.clear();
    await reconcileProvisionals(server, { 'X-Terafolio-User': 'alice' });
    expect(selectClient(useEntities.getState(), offlineClient)?.data).toMatchObject({
      number: 3,
      numberProvisional: false,
    });
    expect(selectSession(useEntities.getState(), offlineSession)?.data).toMatchObject({
      protocolNo: 4,
      protocolProvisional: false,
      clientLabel: '#003 · CC',
    });

    // The same for what is created with the restored server already running.
    server.counters.clear();
    const next = await createClientRecord(makeClientInput({ code: 'DD' }), server);
    const sessionId = await createSessionRecord(next, undefined, server);
    expect(numbers().sort()).toEqual([1, 2, 3, 4]);
    expect(protocols().sort()).toEqual([1, 2, 3, 4, 5]);

    // The number still belongs to this draft, so an empty one gives it back.
    attachSync();
    await saveQueue.flush();
    expect(await closeOrDiscardSession(sessionId, server)).toBe('discarded');
    expect(server.counters.get('alice:protocol')).toBe(4);
  });

  it('creates session online and offline inheriting profile defaults, client fee, clientLabel and incrementing sessionNo', async () => {
    useEntities.getState().put('profile', PROFILE_ID, {
      therapistName: 'Dr. Elena Ionescu',
      defaultDurationMin: 60,
    });
    const clientId = await createClientRecord(makeClientInput({ code: 'ab', fee: 300 }), server);

    const apptId = uuid7();
    const s1Id = await createSessionRecord(
      clientId,
      { date: '2026-04-10', appointmentId: apptId },
      server,
    );
    const s1 = must(selectSession(useEntities.getState(), s1Id));
    expect(s1.data).toMatchObject({
      clientId,
      protocolNo: 1,
      protocolProvisional: false,
      sessionNo: 1,
      date: '2026-04-10',
      durationMin: 60,
      therapistName: 'Dr. Elena Ionescu',
      clientLabel: '#001 · AB',
      q1: '',
      q2: '',
      q3: '',
      q4: '',
      q5: '',
      status: 'in_lucru',
      finalizedAt: null,
      editedAfterFinalizeAt: null,
      revisions: [],
      supervision: false,
      paymentStatus: 'neplatita',
      paymentMethod: null,
      paymentAmount: 300,
      appointmentId: apptId,
    });

    // Offline session creation
    server.offline = true;
    const s2Id = await createSessionRecord(clientId, undefined, server);
    const s2 = must(selectSession(useEntities.getState(), s2Id));
    expect(s2.data.protocolNo).toBe(2);
    expect(s2.data.protocolProvisional).toBe(true);
    expect(s2.data.sessionNo).toBe(2);
    expect(s2.data.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(s2.data.appointmentId).toBeNull();

    // Missing client throws
    await expect(createSessionRecord(uuid7(), undefined, server)).rejects.toThrow();
  });

  it('reconcileProvisionals reconciles clients and protocols in createdAt ASC order and updates matching session clientLabels', async () => {
    // Advance server counters as if another device already claimed client #1..2 and protocol #1..4
    const headers = { 'X-Terafolio-User': 'alice' };
    await server.post('/counters/client/next', {}, CounterNextResponse, headers);
    await server.post('/counters/client/next', {}, CounterNextResponse, headers);
    for (let i = 0; i < 4; i++) {
      await server.post('/counters/protocol/next', {}, CounterNextResponse, headers);
    }

    server.offline = true;
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    const cFirstId = await createClientRecord(makeClientInput({ code: 'AA' }), server);
    vi.spyOn(Date, 'now').mockReturnValue(2000);
    const cSecondId = await createClientRecord(makeClientInput({ code: 'BB' }), server);

    vi.spyOn(Date, 'now').mockReturnValue(3000);
    const sFirstId = await createSessionRecord(cFirstId, undefined, server);
    vi.spyOn(Date, 'now').mockReturnValue(4000);
    const sSecondId = await createSessionRecord(cSecondId, undefined, server);
    // Session whose label was manually customized should NOT be overwritten
    vi.spyOn(Date, 'now').mockReturnValue(5000);
    const sCustomLabelId = await createSessionRecord(cFirstId, undefined, server);
    useEntities.getState().put('session', sCustomLabelId, { clientLabel: 'Etichetă veche' });

    expect(selectClient(useEntities.getState(), cFirstId)?.data).toMatchObject({
      number: 1,
      numberProvisional: true,
    });
    expect(selectClient(useEntities.getState(), cSecondId)?.data).toMatchObject({
      number: 2,
      numberProvisional: true,
    });
    expect(selectSession(useEntities.getState(), sFirstId)?.data.clientLabel).toBe('#001 · AA');
    expect(selectSession(useEntities.getState(), sSecondId)?.data.clientLabel).toBe('#002 · BB');

    server.offline = false;
    const changed = await reconcileProvisionals(server, headers);
    expect(changed).toBe(true);

    // Clients reconciled in createdAt ASC order: cFirst -> #3, cSecond -> #4
    expect(selectClient(useEntities.getState(), cFirstId)?.data).toMatchObject({
      number: 3,
      numberProvisional: false,
    });
    expect(selectClient(useEntities.getState(), cSecondId)?.data).toMatchObject({
      number: 4,
      numberProvisional: false,
    });

    // Session labels updated where they matched old provisional label; protocols reconciled to 5, 6, 7
    expect(selectSession(useEntities.getState(), sFirstId)?.data).toMatchObject({
      clientLabel: '#003 · AA',
      protocolNo: 5,
      allocationId: expect.any(String),
      protocolProvisional: false,
    });
    expect(selectSession(useEntities.getState(), sSecondId)?.data).toMatchObject({
      clientLabel: '#004 · BB',
      protocolNo: 6,
      protocolProvisional: false,
    });
    expect(selectSession(useEntities.getState(), sCustomLabelId)?.data).toMatchObject({
      clientLabel: 'Etichetă veche',
      protocolNo: 7,
      protocolProvisional: false,
    });

    // Already persisted to IndexedDB by flush
    expect((await localDb.records.get(cFirstId))?.dirty).toBe(1);
    expect((await localDb.records.get(sFirstId))?.dirty).toBe(1);

    // Calling again is a no-op
    expect(await reconcileProvisionals(server, headers)).toBe(false);
  });

  it('reconcileProvisionals flushes partial progress when NetworkError occurs mid-reconciliation', async () => {
    server.offline = true;
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    const c1Id = await createClientRecord(makeClientInput({ code: 'AA' }), server);
    vi.spyOn(Date, 'now').mockReturnValue(2000);
    const c2Id = await createClientRecord(makeClientInput({ code: 'BB' }), server);
    await saveQueue.flush();

    let calls = 0;
    const flakyApi: Pick<typeof api, 'post'> = {
      post(path, body, schema, headers) {
        calls++;
        if (calls === 2) return Promise.reject(new NetworkError());
        return server.post(path, body, schema, headers);
      },
    };

    server.offline = false;
    const changed = await reconcileProvisionals(flakyApi, { 'X-Terafolio-User': 'alice' });
    expect(changed).toBe(true);

    // c1 received official number 1 and was flushed to IndexedDB
    expect(selectClient(useEntities.getState(), c1Id)?.data).toMatchObject({
      number: 1,
      numberProvisional: false,
    });
    const c1Row = must(await localDb.records.get(c1Id));
    const c1Decrypted = await vault.decrypt(c1Id, must(c1Row.env));
    expect(c1Decrypted.kind === 'client' && c1Decrypted.data.numberProvisional).toBe(false);

    // c2 remains provisional for next sync
    expect(selectClient(useEntities.getState(), c2Id)?.data).toMatchObject({
      number: 2,
      numberProvisional: true,
    });
  });

  it('SyncEngine.syncNow() automatically reconciles offline client and protocol before push', async () => {
    // Seed server with client #1 (as if created earlier on another device)
    const headers = { 'X-Terafolio-User': 'alice' };
    await server.post('/counters/client/next', {}, CounterNextResponse, headers);
    await server.post('/counters/protocol/next', {}, CounterNextResponse, headers);

    server.offline = true;
    const clientId = await createClientRecord(makeClientInput({ code: 'XY' }), server);
    const sessionId = await createSessionRecord(clientId, undefined, server);
    await saveQueue.flush();

    expect(selectClient(useEntities.getState(), clientId)?.data).toMatchObject({
      number: 1,
      numberProvisional: true,
    });
    expect(selectSession(useEntities.getState(), sessionId)?.data).toMatchObject({
      protocolNo: 1,
      protocolProvisional: true,
      clientLabel: '#001 · XY',
    });

    server.offline = false;
    const engine = new SyncEngine({
      api: server,
      localDb,
      vault,
      entities: useEntities,
      hlc: vault.hlc,
    });
    engines.push(engine);

    await engine.syncNow();

    // Local store has official numbers
    expect(selectClient(useEntities.getState(), clientId)?.data).toMatchObject({
      number: 2,
      numberProvisional: false,
    });
    expect(selectSession(useEntities.getState(), sessionId)?.data).toMatchObject({
      protocolNo: 2,
      protocolProvisional: false,
      clientLabel: '#002 · XY',
    });

    // Server records ALSO have the official numbers (pushed in the same syncNow cycle!)
    const serverClientRow = must(server.records.get(clientId));
    const serverClient = await vault.decrypt(clientId, must(serverClientRow.envelope));
    expect(serverClient.kind).toBe('client');
    if (serverClient.kind === 'client') {
      expect(serverClient.data.number).toBe(2);
      expect(serverClient.data.numberProvisional).toBe(false);
    }

    const serverSessionRow = must(server.records.get(sessionId));
    const serverSession = await vault.decrypt(sessionId, must(serverSessionRow.envelope));
    expect(serverSession.kind).toBe('session');
    if (serverSession.kind === 'session') {
      expect(serverSession.data.protocolNo).toBe(2);
      expect(serverSession.data.protocolProvisional).toBe(false);
      expect(serverSession.data.clientLabel).toBe('#002 · XY');
    }

    // Dirty flags cleared locally
    expect((await localDb.records.get(clientId))?.dirty).toBe(0);
    expect((await localDb.records.get(sessionId))?.dirty).toBe(0);
  });

  function attachSync() {
    const engine = new SyncEngine({
      api: server,
      localDb,
      vault,
      entities: useEntities,
      hlc: vault.hlc,
    });
    engines.push(engine);
    vi.spyOn(saveQueue, 'syncNow').mockImplementation(() => engine.syncNow());
    return engine;
  }

  it('does not release on failed local persistence', async () => {
    const id = await createSessionRecord(
      await createClientRecord(makeClientInput(), server),
      undefined,
      server,
    );
    await saveQueue.flush();
    vi.spyOn(localDb.records, 'put').mockRejectedValueOnce(Error('quota'));
    const post = vi.spyOn(server, 'post');
    await expect(closeOrDiscardSession(id, server)).rejects.toThrow('pending');
    expect(post).not.toHaveBeenCalled();
    expect((await localDb.records.get(id))?.deleted).toBe(false);
  });

  it('keeps remote notes and the allocation when an empty draft closes concurrently', async () => {
    const engine = attachSync();
    const id = await createSessionRecord(
      await createClientRecord(makeClientInput(), server),
      undefined,
      server,
    );
    await saveQueue.flush();
    await engine.syncNow();
    const session = must(selectSession(useEntities.getState(), id));
    const edited = {
      ...session,
      fields: { ...session.fields, q1: vault.hlc.tick() },
      data: { ...session.data, q1: 'Notă' },
    };
    server.records.set(id, {
      id,
      seq: ++server.lastSeq,
      deleted: false,
      envelope: await vault.encrypt(id, edited),
    });
    expect(await closeOrDiscardSession(id, server)).toBe('saved');
    expect(selectSession(useEntities.getState(), id)?.data.q1).toBe('Notă');
    expect(server.counters.get('alice:protocol')).toBe(1);
  });

  it.each(['tab', 'device'])(
    'keeps a payment entered in another %s before an empty draft closes',
    async (source) => {
      const engine = attachSync();
      const id = await createSessionRecord(
        await createClientRecord(makeClientInput(), server),
        undefined,
        server,
      );
      await saveQueue.flush();
      await engine.syncNow();
      const session = must(selectSession(useEntities.getState(), id));
      const stamp = vault.hlc.tick();
      const paid: SessionRecord = {
        ...session,
        fields: { ...session.fields, paymentStatus: stamp, paymentMethod: stamp },
        data: { ...session.data, paymentStatus: 'platita', paymentMethod: 'card' },
      };
      const envelope = await vault.encrypt(id, paid);
      if (source === 'tab') {
        await localDb.records.update(id, { env: envelope, dirty: 1 });
      } else {
        server.records.set(id, { id, seq: ++server.lastSeq, deleted: false, envelope });
      }
      expect(await closeOrDiscardSession(id, server)).toBe('saved');
      expect(selectSession(useEntities.getState(), id)?.data).toMatchObject({
        paymentStatus: 'platita',
        paymentMethod: 'card',
      });
      expect(server.records.get(id)?.deleted).toBe(false);
      expect(server.counters.get('alice:protocol')).toBe(1);
    },
  );

  it('keeps offline notes after a concurrent tombstone and reconciles before retrying push', async () => {
    const engine = attachSync();
    const id = await createSessionRecord(
      await createClientRecord(makeClientInput(), server),
      undefined,
      server,
    );
    await saveQueue.flush();
    await engine.syncNow();
    const original = must(selectSession(useEntities.getState(), id)).data.allocationId;
    useEntities.getState().put('session', id, { q3: 'Offline' });
    await saveQueue.flush();
    server.beforePush = async () => {
      server.beforePush = undefined;
      server.records.set(id, { id, seq: ++server.lastSeq, deleted: true, envelope: null });
    };
    await engine.syncNow();
    expect(server.records.get(id)?.deleted).toBe(true);
    expect(selectSession(useEntities.getState(), id)?.data).toMatchObject({
      q3: 'Offline',
      protocolProvisional: true,
    });
    await engine.syncNow();
    const restored = await vault.decrypt(id, must(server.records.get(id)?.envelope));
    expect(restored.data).toMatchObject({
      q3: 'Offline',
      protocolNo: 2,
      protocolProvisional: false,
      allocationId: expect.any(String),
    });
    expect(restored.data).not.toMatchObject({ allocationId: original });
  });

  it('closeOrDiscardSession handles empty draft + release, non-empty draft, finalized, offline provisional, and NetworkError on release', async () => {
    const clientId = await createClientRecord(makeClientInput({ code: 'CD' }), server);

    // 1. Empty in_lucru online -> discarded + protocol counter released
    const s1Id = await createSessionRecord(clientId, undefined, server);
    expect(selectSession(useEntities.getState(), s1Id)?.data.protocolNo).toBe(1);
    const engine = attachSync();
    await saveQueue.flush();
    await engine.syncNow();
    const postSpy = vi.spyOn(server, 'post');
    expect(await closeOrDiscardSession(s1Id, server)).toBe('discarded');
    expect(selectSession(useEntities.getState(), s1Id)).toBeUndefined();
    expect(postSpy).toHaveBeenCalledWith(
      '/counters/protocol/release',
      { value: 1, allocationId: expect.any(String) },
      expect.anything(),
      { 'X-Terafolio-User': 'alice' },
    );
    expect((await localDb.records.get(s1Id))?.deleted).toBe(true);

    // Next online session reuses protocol 1 because it was released
    const s2Id = await createSessionRecord(clientId, undefined, server);
    expect(selectSession(useEntities.getState(), s2Id)?.data.protocolNo).toBe(1);

    // 2. Non-empty in_lucru -> saved without release
    postSpy.mockClear();
    useEntities.getState().put('session', s2Id, { q1: 'Notă clinică' });
    expect(await closeOrDiscardSession(s2Id, server)).toBe('saved');
    expect(selectSession(useEntities.getState(), s2Id)).toBeDefined();
    expect(postSpy).not.toHaveBeenCalled();

    // 3. Finalized (even if empty) -> saved without release
    const s3Id = await createSessionRecord(clientId, undefined, server);
    useEntities.getState().put('session', s3Id, { status: 'finalizata', finalizedAt: Date.now() });
    postSpy.mockClear();
    expect(await closeOrDiscardSession(s3Id, server)).toBe('saved');
    expect(selectSession(useEntities.getState(), s3Id)).toBeDefined();
    expect(postSpy).not.toHaveBeenCalled();

    // 4. Empty in_lucru offline provisional -> discarded without calling release
    server.offline = true;
    const s4Id = await createSessionRecord(clientId, undefined, server);
    expect(selectSession(useEntities.getState(), s4Id)?.data.protocolProvisional).toBe(true);
    postSpy.mockClear();
    expect(await closeOrDiscardSession(s4Id, server)).toBe('discarded');
    expect(selectSession(useEntities.getState(), s4Id)).toBeUndefined();
    expect(postSpy).not.toHaveBeenCalled();

    // 5. Empty in_lucru official when release fails with NetworkError -> still discarded cleanly
    server.offline = false;
    const s5Id = await createSessionRecord(clientId, undefined, server);
    server.offline = true;
    expect(await closeOrDiscardSession(s5Id, server)).toBe('discarded');
    expect(selectSession(useEntities.getState(), s5Id)).toBeUndefined();

    // 6. Missing session -> saved
    expect(await closeOrDiscardSession(uuid7(), server)).toBe('saved');
  });

  it('deleteClientCascade deletes client and all its sessions without releasing the client counter', async () => {
    const postSpy = vi.spyOn(server, 'post');
    const c1Id = await createClientRecord(makeClientInput({ code: 'AA' }), server);
    const c2Id = await createClientRecord(makeClientInput({ code: 'BB' }), server);
    const s1Id = await createSessionRecord(c1Id, undefined, server);
    const s2Id = await createSessionRecord(c1Id, undefined, server);
    const sOtherId = await createSessionRecord(c2Id, undefined, server);
    await saveQueue.flush();

    postSpy.mockClear();
    await deleteClientCascade(c1Id);

    expect(selectClient(useEntities.getState(), c1Id)).toBeUndefined();
    expect(selectSessionsForClient(useEntities.getState(), c1Id)).toHaveLength(0);
    expect(selectClient(useEntities.getState(), c2Id)).toBeDefined();
    expect(selectSession(useEntities.getState(), sOtherId)).toBeDefined();

    // Tombstones flushed to IndexedDB
    expect((await localDb.records.get(c1Id))?.deleted).toBe(true);
    expect((await localDb.records.get(s1Id))?.deleted).toBe(true);
    expect((await localDb.records.get(s2Id))?.deleted).toBe(true);

    // No counter release called
    expect(postSpy).not.toHaveBeenCalled();

    // Next client gets #3 (counter never released)
    const c3Id = await createClientRecord(makeClientInput({ code: 'CC' }), server);
    expect(selectClient(useEntities.getState(), c3Id)?.data.number).toBe(3);
  });

  it('reconciles offline sessionNo collisions preserving finalized sessions and renumbering colliding drafts', async () => {
    const clientId = await createClientRecord(makeClientInput({ code: 'GH' }), server);

    const finalizedId = uuid7();
    const collidingDraftId = uuid7();
    const secondCollidingDraftId = uuid7();

    vi.spyOn(Date, 'now').mockReturnValueOnce(2000);
    useEntities.getState().create(
      'session',
      finalizedId,
      makeSessionData(clientId, {
        protocolNo: 1,
        sessionNo: 2,
        status: 'finalizata',
        finalizedAt: 2500,
      }),
    );
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000);
    useEntities.getState().create(
      'session',
      collidingDraftId,
      makeSessionData(clientId, {
        protocolNo: 2,
        sessionNo: 2,
        status: 'in_lucru',
      }),
    );
    vi.spyOn(Date, 'now').mockReturnValueOnce(3000);
    useEntities.getState().create(
      'session',
      secondCollidingDraftId,
      makeSessionData(clientId, {
        protocolNo: 3,
        sessionNo: 2,
        status: 'in_lucru',
      }),
    );

    const changed = await reconcileProvisionals(server, { 'X-Terafolio-User': 'alice' });
    expect(changed).toBe(true);

    // Finalized keeps #2 even though its createdAt was later than collidingDraftId
    expect(selectSession(useEntities.getState(), finalizedId)?.data.sessionNo).toBe(2);
    // Colliding drafts renumbered deterministically in createdAt ASC order
    expect(selectSession(useEntities.getState(), collidingDraftId)?.data.sessionNo).toBe(3);
    expect(selectSession(useEntities.getState(), secondCollidingDraftId)?.data.sessionNo).toBe(4);
  });

  it('reconciles cross-device sessionNo collision automatically during SyncEngine.syncNow()', async () => {
    const dbA = new LocalDb(crypto.randomUUID());
    const dbB = new LocalDb(crypto.randomUUID());
    dbs.push(dbA, dbB);
    for (const db of [dbA, dbB]) {
      await db.meta.bulkPut([
        { key: 'userId', value: 'alice' },
        { key: 'deviceId', value: vault.deviceId },
      ]);
    }
    const hlcA = createHlc('dev-a', () => 1);
    const hlcB = createHlc('dev-b', () => 1);
    const storeA = createStore(() => ({ records: new Map<string, Payload>() }));
    const storeB = createStore(() => ({ records: new Map<string, Payload>() }));
    const engineA = new SyncEngine({
      api: server,
      localDb: dbA,
      vault,
      entities: storeA,
      hlc: hlcA,
    });
    const engineB = new SyncEngine({
      api: server,
      localDb: dbB,
      vault,
      entities: storeB,
      hlc: hlcB,
    });
    engines.push(engineA, engineB);

    const writeRecord = async (
      db: LocalDb,
      store: typeof storeA,
      record: ClientRecord | SessionRecord,
    ) => {
      await db.records.put({
        id: record.id,
        seq: 0,
        env: await vault.encrypt(record.id, record),
        dirty: 1,
        deleted: false,
        baseEnv: null,
        baseSeq: 0,
        baseDeleted: false,
      });
      store.setState({ records: new Map(store.getState().records).set(record.id, record) });
    };

    const clientId = uuid7();
    const sessionBId = uuid7();
    const sessionAId = uuid7();

    const sBData = makeSessionData(clientId, {
      protocolNo: 1,
      sessionNo: 1,
      status: 'finalizata',
      finalizedAt: 1000,
    });
    const sBFields: Record<string, string> = {};
    for (const k of Object.keys(sBData)) sBFields[k] = hlcB.tick();
    await writeRecord(dbB, storeB, {
      kind: 'session',
      id: sessionBId,
      data: sBData,
      fields: sBFields,
      deletedHlc: null,
      conflicts: [],
      createdAt: 1000,
      updatedAt: 1000,
    });
    await engineB.syncNow();

    // Device A created session #1 offline (in_lucru, provisional protocol)
    const sAData = makeSessionData(clientId, {
      protocolNo: 1,
      protocolProvisional: true,
      sessionNo: 1,
      status: 'in_lucru',
    });
    const sAFields: Record<string, string> = {};
    for (const k of Object.keys(sAData)) sAFields[k] = hlcA.tick();
    await writeRecord(dbA, storeA, {
      kind: 'session',
      id: sessionAId,
      data: sAData,
      fields: sAFields,
      deletedHlc: null,
      conflicts: [],
      createdAt: 2000,
      updatedAt: 2000,
    });

    await engineA.syncNow();
    await engineB.syncNow();

    const finalA = storeA.getState().records.get(sessionAId) as SessionRecord;
    const finalB = storeA.getState().records.get(sessionBId) as SessionRecord;
    expect(finalB.data.sessionNo).toBe(1);
    expect(finalA.data.sessionNo).toBe(2);
    expect(finalA.data.protocolProvisional).toBe(false);

    // Device B also received the renumbered session from server
    const onB = storeB.getState().records.get(sessionAId) as SessionRecord;
    expect(onB.data.sessionNo).toBe(2);
  });

  it('canExportProtocol blocks when protocolProvisional or client.numberProvisional is true', () => {
    const clientId = uuid7();
    const officialClient: ClientData = {
      ...makeClientInput(),
      number: 1,
      numberProvisional: false,
    };
    const provisionalClient: ClientData = {
      ...makeClientInput(),
      number: 1,
      numberProvisional: true,
    };
    const officialSession = makeSessionData(clientId, { protocolProvisional: false });
    const provisionalSession = makeSessionData(clientId, { protocolProvisional: true });

    expect(canExportProtocol(provisionalSession, officialClient)).toEqual({
      ok: false,
      reason: 'protocol_provisional',
    });
    expect(canExportProtocol(provisionalSession, provisionalClient)).toEqual({
      ok: false,
      reason: 'protocol_provisional',
    });
    expect(canExportProtocol(officialSession, provisionalClient)).toEqual({
      ok: false,
      reason: 'client_provisional',
    });
    expect(canExportProtocol(officialSession, officialClient)).toEqual({ ok: true });
    expect(canExportProtocol(officialSession)).toEqual({ ok: true });
  });

  it('guards against locked vault on mutations and returns false from reconcileProvisionals', async () => {
    await vault.lock();
    await expect(createClientRecord(makeClientInput(), server)).rejects.toThrow('locked');
    await expect(createSessionRecord(uuid7(), undefined, server)).rejects.toThrow('locked');
    await expect(deleteClientCascade(uuid7())).rejects.toThrow('locked');
    expect(await reconcileProvisionals(server)).toBe(false);
  });

  it('SyncEngine.syncNow() aborts before push on mid-reconciliation NetworkError while flushing partial progress, then completes on next sync', async () => {
    server.offline = true;
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000);
    const c1Id = await createClientRecord(makeClientInput({ code: 'AA' }), server);
    vi.spyOn(Date, 'now').mockReturnValueOnce(2000);
    const c2Id = await createClientRecord(makeClientInput({ code: 'BB' }), server);
    await saveQueue.flush();

    server.offline = false;
    let counterCalls = 0;
    let failSecond = true;
    const flakyServer: typeof api = {
      get: (path, schema) => server.get(path, schema),
      events: (cb) => server.events(cb),
      post(path, body, schema, headers) {
        if (path === '/counters/client/next') {
          counterCalls++;
          if (failSecond && counterCalls === 2) {
            return Promise.reject(new NetworkError());
          }
        }
        return server.post(path, body, schema, headers);
      },
    };

    const engine = new SyncEngine({
      api: flakyServer,
      localDb,
      vault,
      entities: useEntities,
      hlc: vault.hlc,
    });
    engines.push(engine);

    // First sync: 1st client reconciled, 2nd fails with NetworkError -> push MUST NOT run!
    await engine.syncNow();

    expect(selectClient(useEntities.getState(), c1Id)?.data).toMatchObject({
      number: 1,
      numberProvisional: false,
    });
    const c1Row = must(await localDb.records.get(c1Id));
    expect(c1Row.dirty).toBe(1);
    const c1Decrypted = await vault.decrypt(c1Id, must(c1Row.env));
    expect(c1Decrypted.kind === 'client' && c1Decrypted.data).toMatchObject({
      number: 1,
      numberProvisional: false,
    });

    expect(selectClient(useEntities.getState(), c2Id)?.data).toMatchObject({
      number: 2,
      numberProvisional: true,
    });
    expect(server.pushes).toEqual([]);
    expect(server.records.size).toBe(0);
    expect(useSyncStatus.getState().state).toBe('offline');

    // Second sync after transient error clears -> reconciles c2 and pushes BOTH official records
    failSecond = false;
    await engine.syncNow();

    expect(selectClient(useEntities.getState(), c1Id)?.data).toMatchObject({
      number: 1,
      numberProvisional: false,
    });
    expect(selectClient(useEntities.getState(), c2Id)?.data).toMatchObject({
      number: 2,
      numberProvisional: false,
    });
    expect(server.records.size).toBe(2);
    for (const [id, expectedNo] of [
      [c1Id, 1],
      [c2Id, 2],
    ] as const) {
      const serverRow = must(server.records.get(id));
      const decrypted = await vault.decrypt(id, must(serverRow.envelope));
      expect(decrypted.kind === 'client' && decrypted.data).toMatchObject({
        number: expectedNo,
        numberProvisional: false,
      });
      expect((await localDb.records.get(id))?.dirty).toBe(0);
    }
    expect(useSyncStatus.getState().state).toBe('idle');
  });

  it('SyncEngine.syncNow() reconciles provisionals even when navigator.onLine reports a false negative', async () => {
    server.offline = true;
    const cId = await createClientRecord(makeClientInput({ code: 'FN' }), server);
    await saveQueue.flush();

    server.offline = false;
    vi.stubGlobal('navigator', { onLine: false });
    const engine = new SyncEngine({
      api: server,
      localDb,
      vault,
      entities: useEntities,
      hlc: vault.hlc,
    });
    engines.push(engine);

    await engine.syncNow();

    expect(selectClient(useEntities.getState(), cId)?.data).toMatchObject({
      number: 1,
      numberProvisional: false,
    });
    const serverRow = must(server.records.get(cId));
    const decrypted = await vault.decrypt(cId, must(serverRow.envelope));
    expect(decrypted.kind === 'client' && decrypted.data.numberProvisional).toBe(false);
  });

  it('aborts createClientRecord, createSessionRecord, and reconcileProvisionals cleanly if vault epoch changes mid-await', async () => {
    // 1. createClientRecord: vault locks & re-unlocks while /counters/client/next is in flight
    const gateClient = Promise.withResolvers<undefined>();
    const delayedClientApi: Pick<typeof api, 'post'> = {
      async post(path, body, schema, headers) {
        await gateClient.promise;
        return server.post(path, body, schema, headers);
      },
    };
    const pendingClient = createClientRecord(makeClientInput({ code: 'LC' }), delayedClientApi);
    await vault.lock();
    await vault.unlock({ userId: 'alice', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    gateClient.resolve(undefined);
    await expect(pendingClient).rejects.toThrow('expired');
    expect(selectClients(useEntities.getState())).toHaveLength(0);

    // 2. createSessionRecord: vault locks & re-unlocks while /counters/protocol/next is in flight
    const clientId = await createClientRecord(makeClientInput({ code: 'LS' }), server);
    const gateSession = Promise.withResolvers<undefined>();
    const delayedSessionApi: Pick<typeof api, 'post'> = {
      async post(path, body, schema, headers) {
        await gateSession.promise;
        return server.post(path, body, schema, headers);
      },
    };
    const pendingSession = createSessionRecord(clientId, undefined, delayedSessionApi);
    await vault.lock();
    await vault.unlock({ userId: 'alice', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    gateSession.resolve(undefined);
    await expect(pendingSession).rejects.toThrow('expired');
    expect(selectAllSessions(useEntities.getState())).toHaveLength(0);

    // 3. reconcileProvisionals: vault locks & re-unlocks while /counters/client/next is in flight
    server.offline = true;
    const provClientId = await createClientRecord(makeClientInput({ code: 'PR' }), server);
    await saveQueue.flush();
    server.offline = false;

    const gateReconcile = Promise.withResolvers<undefined>();
    const delayedReconcileApi: Pick<typeof api, 'post'> = {
      async post(path, body, schema, headers) {
        await gateReconcile.promise;
        return server.post(path, body, schema, headers);
      },
    };
    const pendingReconcile = reconcileProvisionals(delayedReconcileApi, {
      'X-Terafolio-User': 'alice',
    });
    await vault.lock();
    await wipeLocal();
    await vault.unlock({ userId: 'bob', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    gateReconcile.resolve(undefined);
    expect(await pendingReconcile).toBe(false);
    expect(selectClient(useEntities.getState(), provClientId)).toBeUndefined();
    expect(await localDb.records.get(provClientId)).toBeUndefined();
  });

  it('reconcileProvisionals updates session clientLabel prefix even if client code was edited while provisional', async () => {
    const headers = { 'X-Terafolio-User': 'alice' };
    for (let i = 0; i < 4; i++) {
      await server.post('/counters/client/next', {}, CounterNextResponse, headers);
    }

    server.offline = true;
    const cId = await createClientRecord(makeClientInput({ code: 'AA' }), server);
    const sBeforeEdit = await createSessionRecord(cId, undefined, server);
    useEntities.getState().put('client', cId, { code: 'ZZ' });
    const sAfterEdit = await createSessionRecord(cId, undefined, server);
    const sCustom = await createSessionRecord(cId, undefined, server);
    useEntities.getState().put('session', sCustom, { clientLabel: 'Etichetă manuală' });

    expect(selectSession(useEntities.getState(), sBeforeEdit)?.data.clientLabel).toBe('#001 · AA');
    expect(selectSession(useEntities.getState(), sAfterEdit)?.data.clientLabel).toBe('#001 · ZZ');

    server.offline = false;
    expect(await reconcileProvisionals(server, headers)).toBe(true);

    expect(selectClient(useEntities.getState(), cId)?.data).toMatchObject({
      number: 5,
      numberProvisional: false,
      code: 'ZZ',
    });
    expect(selectSession(useEntities.getState(), sBeforeEdit)?.data.clientLabel).toBe('#005 · AA');
    expect(selectSession(useEntities.getState(), sAfterEdit)?.data.clientLabel).toBe('#005 · ZZ');
    expect(selectSession(useEntities.getState(), sCustom)?.data.clientLabel).toBe(
      'Etichetă manuală',
    );
  });
});
