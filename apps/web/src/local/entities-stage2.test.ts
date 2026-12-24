import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand';
import {
  CLIENT_DEFAULTS,
  CounterNextResponse,
  CounterReleaseResponse,
  uuid7,
  type ClientData,
  type SessionData,
  type SessionRevision,
} from '@terafolio/shared';
import { LocalDb, localDb, wipeLocal } from './db';
import { createHlc } from './hlc';
import { vault } from './vault';
import { saveQueue } from './save-queue';
import {
  isClientCodeTaken,
  loadAll,
  selectAllSessions,
  selectClient,
  selectClients,
  selectSession,
  selectSessionsForClient,
  useEntities,
  type Payload,
  type SessionRecord,
} from './entities';
import { SyncEngine } from '../sync/engine';
import { FakeServer } from '../../test/fake-server';

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw Error('Expected defined value');
  return value;
}

function makeClientData(overrides: Partial<ClientData> = {}): ClientData {
  return {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AB',
    startDate: '2026-04-01',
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
    q1: 'Tema ședinței',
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
    paymentAmount: 200,
    appointmentId: null,
    ...overrides,
  };
}

function makeRevision(overrides: Partial<SessionRevision> = {}): SessionRevision {
  return {
    id: uuid7(),
    savedAt: 1700000000000,
    deviceId: 'dev-1',
    date: '2026-04-02',
    q1: 'Versiune anterioară',
    q2: '',
    q3: '',
    q4: '',
    q5: '',
    ...overrides,
  };
}

describe('entities stage 2 — multi-entity store, revisions & conflict resolution', () => {
  beforeEach(async () => {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    await vault.unlock({ userId: 'alice', dekRaw: raw });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    await vault.lock();
    await wipeLocal();
  });

  it('creates, updates, persists encrypted, and removes client records', async () => {
    const id = uuid7();
    const created = useEntities
      .getState()
      .create('client', id, makeClientData({ code: 'MP', reason: 'Anxietate-Confidențial-98765' }));

    expect(created.kind).toBe('client');
    expect(created.id).toBe(id);
    expect(created.conflicts).toEqual([]);
    expect(created.deletedHlc).toBeNull();
    expect(Object.keys(created.fields).sort()).toEqual(Object.keys(created.data).sort());
    expect(selectClient(useEntities.getState(), id)?.data.code).toBe('MP');
    expect(selectClients(useEntities.getState())).toHaveLength(1);

    await saveQueue.flush();
    const row = await localDb.records.get(id);
    expect(row?.dirty).toBe(1);
    expect(JSON.stringify(row)).not.toContain('Anxietate-Confidențial-98765');

    const prevNotesHlc = selectClient(useEntities.getState(), id)?.fields.notes;
    const prevCodeHlc = selectClient(useEntities.getState(), id)?.fields.code;

    useEntities.getState().put('client', id, { code: 'MP', notes: 'Observații clinice' });
    const updated = selectClient(useEntities.getState(), id);
    expect(updated?.data.notes).toBe('Observații clinice');
    expect(updated?.fields.code).toBe(prevCodeHlc);
    expect(updated?.fields.notes).not.toBe(prevNotesHlc);

    await saveQueue.flush();
    useEntities.getState().reset();
    await loadAll();
    expect(selectClient(useEntities.getState(), id)?.data.notes).toBe('Observații clinice');

    useEntities.getState().remove('client', id);
    expect(selectClient(useEntities.getState(), id)).toBeUndefined();
    await saveQueue.flush();
    const tombstoneRow = await localDb.records.get(id);
    expect(tombstoneRow?.deleted).toBe(true);
    expect(tombstoneRow?.env).not.toBeNull();
    const decryptedTombstone = await vault.decrypt(id, must(tombstoneRow?.env));
    expect(decryptedTombstone.deletedHlc).toBeTruthy();
    expect(decryptedTombstone.kind).toBe('client');
    if (decryptedTombstone.kind === 'client') {
      expect(decryptedTombstone.data.notes).toBe('Observații clinice');
    }
  });

  it('throws when calling put on a missing client or session record', () => {
    expect(() => useEntities.getState().put('client', uuid7(), { notes: 'x' })).toThrow();
    expect(() => useEntities.getState().put('session', uuid7(), { q1: 'x' })).toThrow();
  });

  it('creates, updates, removes sessions and sorts selectSessionsForClient by sessionNo DESC, createdAt DESC', async () => {
    const clientA = uuid7();
    const clientB = uuid7();
    useEntities.getState().create('client', clientA, makeClientData({ number: 1, code: 'AA' }));
    useEntities.getState().create('client', clientB, makeClientData({ number: 2, code: 'BB' }));

    const s1 = uuid7();
    const s2 = uuid7();
    const s3 = uuid7();
    const sOther = uuid7();

    vi.spyOn(Date, 'now').mockReturnValueOnce(1000);
    useEntities
      .getState()
      .create('session', s1, makeSessionData(clientA, { sessionNo: 1, protocolNo: 1 }));
    vi.spyOn(Date, 'now').mockReturnValueOnce(2000);
    useEntities
      .getState()
      .create('session', s2, makeSessionData(clientA, { sessionNo: 2, protocolNo: 2 }));
    vi.spyOn(Date, 'now').mockReturnValueOnce(3000);
    useEntities
      .getState()
      .create('session', s3, makeSessionData(clientA, { sessionNo: 2, protocolNo: 3 }));
    vi.spyOn(Date, 'now').mockReturnValueOnce(4000);
    useEntities
      .getState()
      .create('session', sOther, makeSessionData(clientB, { sessionNo: 1, protocolNo: 4 }));

    expect(selectAllSessions(useEntities.getState())).toHaveLength(4);
    expect(selectSession(useEntities.getState(), s2)?.data.protocolNo).toBe(2);

    const forA = selectSessionsForClient(useEntities.getState(), clientA);
    expect(forA.map((s) => s.id)).toEqual([s3, s2, s1]);

    useEntities.getState().put('session', s1, { q1: 'Actualizat' });
    expect(selectSession(useEntities.getState(), s1)?.data.q1).toBe('Actualizat');

    useEntities.getState().remove('session', s2);
    expect(selectSession(useEntities.getState(), s2)).toBeUndefined();
    expect(selectSessionsForClient(useEntities.getState(), clientA).map((s) => s.id)).toEqual([
      s3,
      s1,
    ]);
  });

  it('checks isClientCodeTaken case-insensitively for non-closed clients (activ and pauza) and respects excludeId', () => {
    const activeId = uuid7();
    const pausedId = uuid7();
    const closedId = uuid7();

    useEntities
      .getState()
      .create('client', activeId, makeClientData({ number: 1, code: 'AB', status: 'activ' }));
    useEntities
      .getState()
      .create('client', pausedId, makeClientData({ number: 2, code: 'CD', status: 'pauza' }));
    useEntities
      .getState()
      .create('client', closedId, makeClientData({ number: 3, code: 'EF', status: 'incheiat' }));

    const state = useEntities.getState();
    expect(isClientCodeTaken(state, ' ab ')).toBe(true);
    expect(isClientCodeTaken(state, 'AB', activeId)).toBe(false);
    expect(isClientCodeTaken(state, 'CD')).toBe(true);
    expect(isClientCodeTaken(state, 'CD', pausedId)).toBe(false);
    expect(isClientCodeTaken(state, 'EF')).toBe(false);
    expect(isClientCodeTaken(state, 'ZZ')).toBe(false);
    expect(isClientCodeTaken(state, '   ')).toBe(false);
  });

  it('appendRevision appends unique revisions, updates editedAfterFinalizeAt and HLCs, and persists', async () => {
    const clientId = uuid7();
    const sessionId = uuid7();
    useEntities
      .getState()
      .create(
        'session',
        sessionId,
        makeSessionData(clientId, { status: 'finalizata', finalizedAt: 1000 }),
      );

    const rev1 = makeRevision({ savedAt: 2000, q1: 'Snapshot 1' });
    const rev2 = makeRevision({ savedAt: 3000, q1: 'Snapshot 2' });
    const beforeFields = { ...must(selectSession(useEntities.getState(), sessionId)).fields };

    useEntities.getState().appendRevision(sessionId, rev1, 2500);
    const afterFirstRev1 = selectSession(useEntities.getState(), sessionId);
    useEntities.getState().appendRevision(sessionId, rev1, 2500); // exact duplicate -> early return no-op
    expect(selectSession(useEntities.getState(), sessionId)).toBe(afterFirstRev1);

    useEntities.getState().appendRevision(sessionId, rev1, 2600); // duplicate id ignored, timestamp updated
    useEntities.getState().appendRevision(sessionId, rev2, 3500);

    // Mutating caller's revision object does not mutate store state
    rev1.q1 = 'Mutat extern';
    expect(selectSession(useEntities.getState(), sessionId)?.data.revisions[0]?.q1).toBe(
      'Snapshot 1',
    );

    const updated = must(selectSession(useEntities.getState(), sessionId));
    expect(updated.data.revisions.map((r) => r.id)).toEqual([rev1.id, rev2.id]);
    expect(updated.data.editedAfterFinalizeAt).toBe(3500);
    expect(must(updated.fields.revisions) > must(beforeFields.revisions)).toBe(true);
    expect(
      must(updated.fields.editedAfterFinalizeAt) > must(beforeFields.editedAfterFinalizeAt),
    ).toBe(true);

    await saveQueue.flush();
    useEntities.getState().reset();
    await loadAll();
    const reloaded = must(selectSession(useEntities.getState(), sessionId));
    expect(reloaded.data.revisions.map((r) => r.id)).toEqual([rev1.id, rev2.id]);
    expect(reloaded.data.editedAfterFinalizeAt).toBe(3500);

    expect(() => useEntities.getState().appendRevision(uuid7(), rev1, 4000)).toThrow();
  });

  it('resolveConflict handles keep_current, take_conflict, append_both, and missing conflict no-op', async () => {
    const clientId = uuid7();
    const sessionId = uuid7();
    const created = useEntities.getState().create(
      'session',
      sessionId,
      makeSessionData(clientId, {
        q1: 'Text curent Q1',
        q2: 'Text curent Q2',
        q3: 'Text curent Q3',
        q4: '',
      }),
    );

    const withConflicts: SessionRecord = {
      ...created,
      conflicts: [
        { field: 'q1', value: 'Text conflict Q1', hlc: 'hlc-1', detectedAt: 100 },
        { field: 'q2', value: 'Text conflict Q2', hlc: 'hlc-2', detectedAt: 101 },
        { field: 'q3', value: 'Text conflict Q3', hlc: 'hlc-3', detectedAt: 102 },
        { field: 'q4', value: 'Doar din conflict', hlc: 'hlc-4', detectedAt: 103 },
      ],
    };
    useEntities.getState().hydrate([withConflicts]);

    const hlcBeforeQ1 = must(must(selectSession(useEntities.getState(), sessionId)).fields.q1);
    useEntities.getState().resolveConflict(sessionId, 'q1', 'hlc-1', 'keep_current');
    let current = must(selectSession(useEntities.getState(), sessionId));
    expect(current.data.q1).toBe('Text curent Q1');
    expect(must(current.fields.q1) > hlcBeforeQ1).toBe(true);
    expect(current.conflicts.some((c) => c.field === 'q1' && c.hlc === 'hlc-1')).toBe(false);

    useEntities.getState().resolveConflict(sessionId, 'q2', 'hlc-2', 'take_conflict');
    current = must(selectSession(useEntities.getState(), sessionId));
    expect(current.data.q2).toBe('Text conflict Q2');
    expect(current.conflicts.some((c) => c.field === 'q2')).toBe(false);

    useEntities.getState().resolveConflict(sessionId, 'q3', 'hlc-3', 'append_both');
    current = must(selectSession(useEntities.getState(), sessionId));
    expect(current.data.q3).toBe('Text curent Q3\n\nText conflict Q3');
    expect(current.conflicts.some((c) => c.field === 'q3')).toBe(false);

    useEntities.getState().resolveConflict(sessionId, 'q4', 'hlc-4', 'append_both');
    current = must(selectSession(useEntities.getState(), sessionId));
    expect(current.data.q4).toBe('Doar din conflict');
    expect(current.conflicts).toEqual([]);

    // Missing conflict is a no-op
    const snapshotBefore = selectSession(useEntities.getState(), sessionId);
    useEntities.getState().resolveConflict(sessionId, 'q1', 'missing-hlc', 'take_conflict');
    expect(selectSession(useEntities.getState(), sessionId)).toBe(snapshotBefore);

    await saveQueue.flush();
    useEntities.getState().reset();
    await loadAll();
    const reloaded = must(selectSession(useEntities.getState(), sessionId));
    expect(reloaded.data.q1).toBe('Text curent Q1');
    expect(reloaded.data.q2).toBe('Text conflict Q2');
    expect(reloaded.data.q3).toBe('Text curent Q3\n\nText conflict Q3');
    expect(reloaded.data.q4).toBe('Doar din conflict');
    expect(reloaded.conflicts).toEqual([]);
  });

  it('FakeServer supports per-user client/protocol counters and protocol release', async () => {
    const server = new FakeServer();
    const alice = { 'X-Terafolio-User': 'alice' };
    const bob = { 'X-Terafolio-User': 'bob' };

    expect(await server.post('/counters/client/next', {}, CounterNextResponse, alice)).toEqual({
      value: 1,
    });
    expect(await server.post('/counters/client/next', {}, CounterNextResponse, alice)).toEqual({
      value: 2,
    });
    expect(await server.post('/counters/client/next', {}, CounterNextResponse, bob)).toEqual({
      value: 1,
    });

    const next = () => server.post('/counters/protocol/next', {}, CounterNextResponse, alice);
    expect((await next()).value).toBe(1);
    const grant = await next();
    expect(grant.value).toBe(2);

    // Release matching latest protocol counter succeeds
    expect(
      await server.post('/counters/protocol/release', grant, CounterReleaseResponse, alice),
    ).toEqual({ released: true, value: 1 });

    // Release non-matching value fails without decrementing
    expect(
      await server.post('/counters/protocol/release', grant, CounterReleaseResponse, alice),
    ).toEqual({ released: false, value: 1 });

    // Next protocol counter reuses 2
    expect((await next()).value).toBe(2);
  });

  it('rebases session edits across tabs preserving union of revisions[] and max editedAfterFinalizeAt', async () => {
    const clientId = uuid7();
    const sessionId = uuid7();
    const base = useEntities
      .getState()
      .create(
        'session',
        sessionId,
        makeSessionData(clientId, { status: 'finalizata', finalizedAt: 1000 }),
      );
    await saveQueue.flush();

    const revTabA = makeRevision({
      id: '018f0000-0000-7000-8000-000000000201',
      savedAt: 2000,
      q1: 'Tab A',
    });
    const revTabB = makeRevision({
      id: '018f0000-0000-7000-8000-000000000202',
      savedAt: 3000,
      q1: 'Tab B',
    });

    // Tab A appends revTabA and flushes to IndexedDB
    useEntities.getState().appendRevision(sessionId, revTabA, 2500);
    await saveQueue.flush();

    // Tab B still had the pre-Tab-A snapshot in memory, appends revTabB with older editedAfterFinalizeAt
    useEntities.getState().hydrate([base]);
    useEntities.getState().appendRevision(sessionId, revTabB, 2200);
    await saveQueue.flush();

    useEntities.getState().reset();
    await loadAll();
    const merged = must(selectSession(useEntities.getState(), sessionId));
    expect(merged.data.revisions.map((r) => r.id)).toEqual([revTabA.id, revTabB.id]);
    expect(merged.data.editedAfterFinalizeAt).toBe(2500);
  });

  it('preserves a newly synced conflict in IndexedDB while flushing a debounced local edit to another field', async () => {
    const clientId = uuid7();
    const sessionId = uuid7();
    const initial = useEntities
      .getState()
      .create(
        'session',
        sessionId,
        makeSessionData(clientId, { q1: 'Inițial Q1', q2: 'Inițial Q2' }),
      );
    await saveQueue.flush();

    // User starts a debounced local edit on q2 (pending in saveQueue, not yet flushed)
    useEntities.getState().put('session', sessionId, { q2: 'Edit local Q2' });

    // During the 400ms debounce window, a sync pull writes a long-text conflict on q1 into IndexedDB
    const syncedConflict = {
      field: 'q1',
      value: 'Text de pe alt dispozitiv',
      hlc: '9999999999999-00001-remote',
      detectedAt: 5000,
    };
    const syncedRecord: SessionRecord = {
      ...initial,
      data: { ...initial.data, q1: 'Text sincronizat Q1' },
      fields: { ...initial.fields, q1: '9999999999999-00002-remote' },
      conflicts: [syncedConflict],
      updatedAt: 5000,
    };
    const existingRow = must(await localDb.records.get(sessionId));
    await localDb.records.put({
      ...existingRow,
      seq: 1,
      dirty: 0,
      env: await vault.encrypt(sessionId, syncedRecord),
      baseEnv: null,
      baseSeq: 1,
      baseDeleted: false,
    });

    await saveQueue.flush();

    const inStore = must(selectSession(useEntities.getState(), sessionId));
    expect(inStore.data.q2).toBe('Edit local Q2');
    expect(inStore.data.q1).toBe('Text sincronizat Q1');
    expect(inStore.conflicts).toEqual([syncedConflict]);

    const rowAfter = must(await localDb.records.get(sessionId));
    const inDb = await vault.decrypt(sessionId, must(rowAfter.env));
    expect(inDb.conflicts).toEqual([syncedConflict]);
    expect(inDb.kind).toBe('session');
    if (inDb.kind === 'session') {
      expect(inDb.data.q2).toBe('Edit local Q2');
      expect(inDb.data.q1).toBe('Text sincronizat Q1');
    }
  });

  it('does not resurrect a conflict resolved by another tab when this tab flushes a stale edit to another field', async () => {
    const clientId = uuid7();
    const sessionId = uuid7();
    const created = useEntities
      .getState()
      .create('session', sessionId, makeSessionData(clientId, { q1: 'Text Q1', q2: 'Text Q2' }));

    const staleConflict = {
      field: 'q1',
      value: 'Text conflict Q1',
      hlc: '0000000000001-00001-remote',
      detectedAt: 1000,
    };
    const withConflict: SessionRecord = {
      ...created,
      conflicts: [staleConflict],
    };
    useEntities.getState().hydrate([withConflict]);
    const existingRow = await localDb.records.get(sessionId);
    await localDb.records.put({
      id: sessionId,
      seq: existingRow?.seq ?? 1,
      dirty: 0,
      deleted: false,
      env: await vault.encrypt(sessionId, withConflict),
      baseEnv: null,
      baseSeq: existingRow?.seq ?? 1,
      baseDeleted: false,
    });

    // Tab A makes a stale local edit on q2 while still holding staleConflict in memory
    useEntities.getState().put('session', sessionId, { q2: 'Edit Tab A pe Q2' });

    // Before Tab A flushes, Tab B resolves the conflict on q1 in IndexedDB and advances fields.q1
    const resolvedByTabB: SessionRecord = {
      ...withConflict,
      data: { ...withConflict.data, q1: 'Rezolvat de Tab B' },
      fields: { ...withConflict.fields, q1: '9999999999999-00005-tabB' },
      conflicts: [],
      updatedAt: 6000,
    };
    await localDb.records.put({
      id: sessionId,
      seq: 1,
      dirty: 1,
      deleted: false,
      env: await vault.encrypt(sessionId, resolvedByTabB),
      baseEnv: null,
      baseSeq: 1,
      baseDeleted: false,
    });

    await saveQueue.flush();

    const inStore = must(selectSession(useEntities.getState(), sessionId));
    expect(inStore.conflicts).toEqual([]);
    expect(inStore.data.q1).toBe('Rezolvat de Tab B');
    expect(inStore.data.q2).toBe('Edit Tab A pe Q2');

    const rowAfter = must(await localDb.records.get(sessionId));
    const inDb = await vault.decrypt(sessionId, must(rowAfter.env));
    expect(inDb.conflicts).toEqual([]);
  });

  it('keeps local resolveConflict removed when flushing against an older IndexedDB row that still contains the conflict', async () => {
    const clientId = uuid7();
    const sessionId = uuid7();
    const created = useEntities
      .getState()
      .create('session', sessionId, makeSessionData(clientId, { q1: 'Text curent Q1' }));

    const existingConflict = {
      field: 'q1',
      value: 'Text conflict Q1',
      hlc: '0000000000001-00001-remote',
      detectedAt: 1000,
    };
    const withConflict: SessionRecord = {
      ...created,
      conflicts: [existingConflict],
    };
    // Older IndexedDB row still contains existingConflict
    await localDb.records.put({
      id: sessionId,
      seq: 1,
      dirty: 0,
      deleted: false,
      env: await vault.encrypt(sessionId, withConflict),
      baseEnv: null,
      baseSeq: 1,
      baseDeleted: false,
    });
    useEntities.getState().hydrate([withConflict]);

    useEntities.getState().resolveConflict(sessionId, 'q1', existingConflict.hlc, 'take_conflict');
    await saveQueue.flush();

    const inStore = must(selectSession(useEntities.getState(), sessionId));
    expect(inStore.conflicts).toEqual([]);
    expect(inStore.data.q1).toBe('Text conflict Q1');

    const rowAfter = must(await localDb.records.get(sessionId));
    const inDb = await vault.decrypt(sessionId, must(rowAfter.env));
    expect(inDb.conflicts).toEqual([]);
    expect(inDb.kind).toBe('session');
    if (inDb.kind === 'session') {
      expect(inDb.data.q1).toBe('Text conflict Q1');
    }
  });

  it('syncs session revisions union and conflict resolution end-to-end across two devices via SyncEngine', async () => {
    vi.useRealTimers();
    const server = new FakeServer();
    const dbA = new LocalDb(crypto.randomUUID());
    const dbB = new LocalDb(crypto.randomUUID());
    try {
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

      const clientId = uuid7();
      const sessionId = uuid7();
      const writeRow = async (db: LocalDb, store: typeof storeA, payload: SessionRecord) => {
        const prev = await db.records.get(payload.id);
        await db.records.put({
          id: payload.id,
          seq: prev?.seq ?? 0,
          env: await vault.encrypt(payload.id, payload),
          dirty: 1,
          deleted: false,
          baseEnv: prev?.dirty ? prev.baseEnv : (prev?.env ?? null),
          baseSeq: prev?.dirty ? prev.baseSeq : (prev?.seq ?? 0),
          baseDeleted: false,
        });
        store.setState({ records: new Map(store.getState().records).set(payload.id, payload) });
      };

      const initialData = makeSessionData(clientId, {
        q1: 'Bază',
        status: 'finalizata',
        finalizedAt: 1000,
      });
      const initialFields: Record<string, string> = {};
      for (const key of Object.keys(initialData)) initialFields[key] = hlcA.tick();
      const initial: SessionRecord = {
        kind: 'session',
        id: sessionId,
        data: initialData,
        fields: initialFields,
        conflicts: [],
        deletedHlc: null,
        createdAt: 100,
        updatedAt: 100,
      };
      await writeRow(dbA, storeA, initial);
      await engineA.syncNow();
      await engineB.syncNow();

      // Both devices edit q1 and append distinct revisions offline
      const revA = makeRevision({
        id: '018f0000-0000-7000-8000-000000000301',
        savedAt: 2000,
        q1: 'Rev A',
      });
      const revB = makeRevision({
        id: '018f0000-0000-7000-8000-000000000302',
        savedAt: 2100,
        q1: 'Rev B',
      });

      const curA = storeA.getState().records.get(sessionId) as SessionRecord;
      await writeRow(dbA, storeA, {
        ...curA,
        data: { ...curA.data, q1: 'Edit A', revisions: [revA], editedAfterFinalizeAt: 2000 },
        fields: {
          ...curA.fields,
          q1: hlcA.tick(),
          revisions: hlcA.tick(),
          editedAfterFinalizeAt: hlcA.tick(),
        },
        updatedAt: 2000,
      });

      hlcB.tick();
      const curB = storeB.getState().records.get(sessionId) as SessionRecord;
      await writeRow(dbB, storeB, {
        ...curB,
        data: { ...curB.data, q1: 'Edit B', revisions: [revB], editedAfterFinalizeAt: 2100 },
        fields: {
          ...curB.fields,
          q1: hlcB.tick(),
          revisions: hlcB.tick(),
          editedAfterFinalizeAt: hlcB.tick(),
        },
        updatedAt: 2100,
      });

      await engineA.syncNow();
      await engineB.syncNow();
      await engineA.syncNow();

      const syncedA = storeA.getState().records.get(sessionId) as SessionRecord;
      const syncedB = storeB.getState().records.get(sessionId) as SessionRecord;
      expect(syncedA.data.revisions.map((r) => r.id)).toEqual([revA.id, revB.id]);
      expect(syncedB.data.revisions.map((r) => r.id)).toEqual([revA.id, revB.id]);
      expect(syncedA.data.editedAfterFinalizeAt).toBe(2100);
      expect(syncedA.conflicts).toHaveLength(1);
      expect(syncedA.conflicts[0]?.field).toBe('q1');

      // Device A resolves the conflict while Device B edits q2 concurrently
      await writeRow(dbA, storeA, {
        ...syncedA,
        data: { ...syncedA.data, q1: 'Rezolvat A' },
        fields: { ...syncedA.fields, q1: hlcA.tick() },
        conflicts: [],
        updatedAt: 3000,
      });
      await writeRow(dbB, storeB, {
        ...syncedB,
        data: { ...syncedB.data, q2: 'Notă B' },
        fields: { ...syncedB.fields, q2: hlcB.tick() },
        updatedAt: 3000,
      });

      await engineA.syncNow();
      await engineB.syncNow();
      await engineA.syncNow();

      const finalA = storeA.getState().records.get(sessionId) as SessionRecord;
      const finalB = storeB.getState().records.get(sessionId) as SessionRecord;
      expect(finalA.conflicts).toEqual([]);
      expect(finalB.conflicts).toEqual([]);
      expect(finalA.data.q1).toBe('Rezolvat A');
      expect(finalA.data.q2).toBe('Notă B');
      expect(finalB.data).toEqual(finalA.data);

      engineA.stop();
      engineB.stop();
    } finally {
      await dbA.delete();
      await dbB.delete();
    }
  });
});
