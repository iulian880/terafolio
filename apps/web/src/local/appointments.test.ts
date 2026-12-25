import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand';
import {
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  LONG_TEXT_FIELDS,
  PROFILE_ID,
  expandAppointmentOccurrences,
  uuid7,
  type AppointmentData,
  type AppointmentOverride,
  type ClientData,
} from '@terafolio/shared';
import { ApiError } from '../api/client';
import { FakeServer } from '../../test/fake-server';
import { LocalDb, localDb, wipeLocal } from './db';
import { createHlc } from './hlc';
import { vault } from './vault';
import { saveQueue } from './save-queue';
import {
  loadAll,
  selectAllSessions,
  selectAppointment,
  selectAppointments,
  selectAppointmentsForClient,
  selectClient,
  selectSession,
  selectTodayAppointmentClientCount,
  useEntities,
  type AppointmentRecord,
  type Payload,
} from './entities';
import {
  cancelAppointment,
  createAppointmentRecord,
  deleteAppointmentOccurrence,
  deleteAppointmentRecord,
  hasLinkedSession,
  markAttendanceAndOpenProtocol,
  updateAppointmentOccurrence,
  updateAppointmentSeries,
} from './appointments';
import { createClientRecord, createSessionRecord, deleteClientCascade } from './numbering';
import { merge3, mergeAppointmentOverrides } from '../sync/merge';
import { SyncEngine } from '../sync/engine';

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

function makeAppointmentRecord(
  id: string,
  clientId: string,
  dataOverrides: Partial<AppointmentData> = {},
  fieldOverrides: Record<string, string> = {},
): AppointmentRecord {
  const data: AppointmentData = {
    clientId,
    date: '2026-04-06',
    startTime: '10:00',
    tz: DEFAULT_APPOINTMENT_TZ,
    durationMin: 50,
    status: 'programata',
    note: '',
    series: { freq: 'weekly', until: null, count: 10 },
    overrides: {},
    sessionId: null,
    ...dataOverrides,
  };
  const fields: Record<string, string> = {};
  for (const key of Object.keys(data)) fields[key] = '1';
  Object.assign(fields, fieldOverrides);
  return {
    kind: 'appointment',
    id,
    data,
    fields,
    conflicts: [],
    deletedHlc: null,
    createdAt: 100,
    updatedAt: 200,
  };
}

describe('appointments — encrypted store, selectors, CRDT overrides merge, protocol link & cascade delete', () => {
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
    await vault.lock();
    await wipeLocal();
    await Promise.all(dbs.splice(0).map((db) => db.delete()));
  });

  it('removes just a moved date, even after reload and a concurrent edit on another device', async () => {
    const clientId = await createClientRecord(makeClientInput(), server);
    const id = createAppointmentRecord({
      clientId,
      date: '2026-04-06',
      startTime: '10:00',
      series: { freq: 'weekly', until: null, count: 3 },
    });
    const data = () => must(selectAppointment(useEntities.getState(), id)).data;
    const day = '2026-04-13';
    const moved = '2026-04-15';
    const beforeMove = must(expandAppointmentOccurrences(id, data(), day, day)[0]);
    updateAppointmentOccurrence(id, day, { date: moved, note: 'Notă punctuală' });
    expect(deleteAppointmentOccurrence(beforeMove)).toBe(false);
    const occ = must(expandAppointmentOccurrences(id, data(), moved, moved)[0]);
    const sessionId = await markAttendanceAndOpenProtocol(occ, {}, server);
    expect(deleteAppointmentOccurrence(occ)).toBe(true);
    expect(deleteAppointmentOccurrence(occ)).toBe(false);
    await saveQueue.flush();
    useEntities.getState().reset();
    await loadAll();
    expect(selectSession(useEntities.getState(), sessionId)).toBeDefined();
    expect(data().overrides[day]).toEqual({ deleted: true, hlc: expect.any(String) });
    expect(expandAppointmentOccurrences(id, data(), moved, moved)).toEqual([]);
    expect(
      expandAppointmentOccurrences(id, data(), '2026-04-01', '2026-05-01').map(
        (o) => o.originalDate,
      ),
    ).toEqual(['2026-04-06', '2026-04-20']);
    const other = { [day]: { startTime: '13:00', hlc: vault.hlc.tick() } };
    expect(mergeAppointmentOverrides(data().overrides, other)).toEqual(data().overrides);
    expect(mergeAppointmentOverrides(other, data().overrides)).toEqual(data().overrides);
    expect(selectTodayAppointmentClientCount(useEntities.getState(), moved)).toBe(0);
  });

  it('never promotes a stale single-date delete to a series delete', async () => {
    const clientId = await createClientRecord(makeClientInput(), server);
    const date = '2026-04-06';
    const id = createAppointmentRecord({ clientId, date, startTime: '10:00' });
    const row = () => selectAppointment(useEntities.getState(), id);
    const single = must(expandAppointmentOccurrences(id, must(row()).data, date, date)[0]);
    updateAppointmentSeries(id, { series: { freq: 'biweekly', until: null, count: 2 } });
    expect(deleteAppointmentOccurrence(single)).toBe(false);
    expect(row()).toBeDefined();
    updateAppointmentSeries(id, { series: null });
    expect(deleteAppointmentOccurrence(single)).toBe(true);
    expect(row()).toBeUndefined();
  });

  it('encrypts appointments with zero plaintext in IndexedDB and reloads cleanly', async () => {
    useEntities.getState().put('profile', PROFILE_ID, { defaultDurationMin: 60 });
    const clientId = await createClientRecord(makeClientInput({ code: 'MP' }), server);

    const apptId = createAppointmentRecord({
      clientId,
      date: '2026-04-10',
      startTime: '14:30',
      note: 'Notă-Confidențială-Programare-77123',
    });

    const created = must(selectAppointment(useEntities.getState(), apptId));
    expect(created.data).toMatchObject({
      clientId,
      date: '2026-04-10',
      startTime: '14:30',
      tz: DEFAULT_APPOINTMENT_TZ,
      durationMin: 60,
      status: 'programata',
      note: 'Notă-Confidențială-Programare-77123',
      series: null,
      overrides: {},
      sessionId: null,
    });

    await saveQueue.flush();
    const rawRow = must(await localDb.records.get(apptId));
    expect(rawRow.dirty).toBe(1);
    const serialized = JSON.stringify(rawRow);
    expect(serialized).not.toContain('Notă-Confidențială-Programare-77123');
    expect(serialized).not.toContain('14:30');
    expect(serialized).not.toContain('2026-04-10');

    useEntities.getState().reset();
    await loadAll();

    const reloaded = must(selectAppointment(useEntities.getState(), apptId));
    expect(reloaded.data.note).toBe('Notă-Confidențială-Programare-77123');
    expect(reloaded.data.startTime).toBe('14:30');
    expect(reloaded.data.durationMin).toBe(60);
  });

  it('validates locked vault and missing client on createAppointmentRecord and handles series/occurrence/cancel/delete helpers', async () => {
    expect(() =>
      createAppointmentRecord({
        clientId: uuid7(),
        date: '2026-04-10',
        startTime: '09:00',
      }),
    ).toThrow();

    const clientId = uuid7();
    useEntities.getState().create('client', clientId, {
      ...makeClientInput({ code: 'ZZ' }),
      number: 1,
      numberProvisional: false,
    });

    // Single appointment: updateAppointmentOccurrence updates base fields directly without overrides
    const singleId = createAppointmentRecord({
      clientId,
      date: '2026-04-10',
      startTime: '09:00',
    });
    updateAppointmentOccurrence(singleId, '2026-04-10', {
      startTime: '10:30',
      status: 'confirmata',
      note: 'Confirmat telefonic',
    });
    const single = must(selectAppointment(useEntities.getState(), singleId));
    expect(single.data.startTime).toBe('10:30');
    expect(single.data.status).toBe('confirmata');
    expect(single.data.note).toBe('Confirmat telefonic');
    expect(single.data.overrides).toEqual({});

    // Recurring appointment: updateAppointmentOccurrence creates per-date override with HLC
    const recId = createAppointmentRecord({
      clientId,
      date: '2026-04-06',
      startTime: '11:00',
      series: { freq: 'weekly', until: null, count: 4 },
    });
    updateAppointmentOccurrence(recId, '2026-04-13', { startTime: '12:00' });
    let rec = must(selectAppointment(useEntities.getState(), recId));
    expect(rec.data.overrides['2026-04-13']?.startTime).toBe('12:00');
    expect(rec.data.overrides['2026-04-13']?.hlc).toBeTruthy();

    // Cancel single occurrence of recurring series
    cancelAppointment(recId, 'occurrence', '2026-04-20');
    rec = must(selectAppointment(useEntities.getState(), recId));
    expect(rec.data.status).toBe('programata');
    expect(rec.data.overrides['2026-04-20']?.status).toBe('anulata');

    // Update series and cancel whole series
    updateAppointmentSeries(recId, { note: 'Seria de luni' });
    cancelAppointment(recId, 'series');
    rec = must(selectAppointment(useEntities.getState(), recId));
    expect(rec.data.note).toBe('Seria de luni');
    expect(rec.data.status).toBe('anulata');

    // Delete record
    deleteAppointmentRecord(singleId);
    expect(selectAppointment(useEntities.getState(), singleId)).toBeUndefined();
    expect(selectAppointments(useEntities.getState()).map((a) => a.id)).toEqual([recId]);

    // Locked vault guard
    await vault.lock();
    expect(() =>
      createAppointmentRecord({
        clientId,
        date: '2026-04-15',
        startTime: '09:00',
      }),
    ).toThrow('locked');
  });

  it('computes selectTodayAppointmentClientCount with distinct active clients, excluding cancelled and deleted clients', async () => {
    const c1 = await createClientRecord(makeClientInput({ code: 'AA' }), server);
    const c2 = await createClientRecord(makeClientInput({ code: 'BB' }), server);
    const c3 = await createClientRecord(makeClientInput({ code: 'CC' }), server);
    const cDeleted = await createClientRecord(makeClientInput({ code: 'DD' }), server);

    // c1 has 2 non-cancelled appointments today -> counted once
    createAppointmentRecord({ clientId: c1, date: '2026-04-13', startTime: '09:00' });
    createAppointmentRecord({ clientId: c1, date: '2026-04-13', startTime: '15:00' });

    // c2 has recurring weekly starting 2026-04-06 -> hits 2026-04-13
    createAppointmentRecord({
      clientId: c2,
      date: '2026-04-06',
      startTime: '10:00',
      series: { freq: 'weekly', until: null, count: 4 },
    });

    // c3 has cancelled appointment today -> excluded
    createAppointmentRecord({
      clientId: c3,
      date: '2026-04-13',
      startTime: '11:00',
      status: 'anulata',
    });

    // cDeleted has appointment today, then client is removed -> excluded
    createAppointmentRecord({ clientId: cDeleted, date: '2026-04-13', startTime: '12:00' });
    useEntities.getState().remove('client', cDeleted);

    expect(selectTodayAppointmentClientCount(useEntities.getState(), '2026-04-13')).toBe(2);
    expect(selectTodayAppointmentClientCount(useEntities.getState(), '2026-04-14')).toBe(0);
  });

  it('mergeAppointmentOverrides unions disjoint dates, resolves same-date by max HLC + deterministic tie-break, and returns shallow copies', () => {
    const a: Record<string, AppointmentOverride> = {
      '2026-04-06': { status: 'efectuata', hlc: '0002-a' },
      '2026-04-13': { startTime: '10:00', hlc: '0005-a' },
      '2026-04-20': { startTime: '09:00', hlc: '0005-tie' },
    };
    const b: Record<string, AppointmentOverride> = {
      '2026-04-13': { startTime: '11:00', hlc: '0003-b' },
      '2026-04-20': { startTime: '12:00', hlc: '0005-tie' },
      '2026-04-27': { status: 'anulata', hlc: '0004-b' },
    };

    const merged = mergeAppointmentOverrides(a, b);
    expect(Object.keys(merged).sort()).toEqual([
      '2026-04-06',
      '2026-04-13',
      '2026-04-20',
      '2026-04-27',
    ]);
    expect(merged['2026-04-06']).toEqual({ status: 'efectuata', hlc: '0002-a' });
    expect(merged['2026-04-13']).toEqual({ startTime: '10:00', hlc: '0005-a' });
    expect(merged['2026-04-27']).toEqual({ status: 'anulata', hlc: '0004-b' });
    // Tie-break is deterministic regardless of argument order
    const mergedReverse = mergeAppointmentOverrides(b, a);
    expect(merged['2026-04-20']).toEqual(mergedReverse['2026-04-20']);
    // Immutability: mutating result does not mutate inputs
    must(merged['2026-04-06']).status = 'anulata';
    expect(a['2026-04-06']?.status).toBe('efectuata');
  });

  it('merge3 merges overrides per occurrence and records long-text conflict on appointment note', () => {
    const id = uuid7();
    const clientId = uuid7();
    const base = makeAppointmentRecord(id, clientId, { note: 'Notă bază' });
    const local = makeAppointmentRecord(
      id,
      clientId,
      {
        note: 'Notă locală',
        overrides: { '2026-04-06': { status: 'anulata', hlc: '0003-a' } },
      },
      { note: '0003-a', overrides: '0003-a' },
    );
    const remote = makeAppointmentRecord(
      id,
      clientId,
      {
        note: 'Notă remote',
        overrides: { '2026-04-13': { startTime: '15:00', hlc: '0004-b' } },
      },
      { note: '0004-b', overrides: '0004-b' },
    );

    const merged = merge3(base, local, remote, LONG_TEXT_FIELDS.appointment, 9000);
    expect(merged.data.overrides['2026-04-06']).toEqual({ status: 'anulata', hlc: '0003-a' });
    expect(merged.data.overrides['2026-04-13']).toEqual({ startTime: '15:00', hlc: '0004-b' });
    expect(merged.fields.overrides).toBe('0004-b');
    expect(merged.data.note).toBe('Notă remote');
    expect(merged.conflicts).toEqual([
      { field: 'note', value: 'Notă locală', hlc: '0003-a', detectedAt: 9000 },
    ]);
  });

  it('syncs per-occurrence overrides across two devices via SyncEngine without losing either device edit', async () => {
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

    const writeRow = async (db: LocalDb, store: typeof storeA, payload: AppointmentRecord) => {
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

    const clientId = uuid7();
    const apptId = uuid7();
    const initial = makeAppointmentRecord(apptId, clientId);
    const initFields: Record<string, string> = {};
    for (const k of Object.keys(initial.data)) initFields[k] = hlcA.tick();
    await writeRow(dbA, storeA, { ...initial, fields: initFields });
    await engineA.syncNow();
    await engineB.syncNow();

    // Device A cancels 2026-04-06; Device B reschedules 2026-04-13
    const curA = storeA.getState().records.get(apptId) as AppointmentRecord;
    const ovA: AppointmentOverride = { status: 'anulata', hlc: hlcA.tick() };
    await writeRow(dbA, storeA, {
      ...curA,
      data: { ...curA.data, overrides: { '2026-04-06': ovA } },
      fields: { ...curA.fields, overrides: hlcA.tick() },
      updatedAt: 2000,
    });

    const curB = storeB.getState().records.get(apptId) as AppointmentRecord;
    const ovB: AppointmentOverride = { startTime: '16:00', hlc: hlcB.tick() };
    await writeRow(dbB, storeB, {
      ...curB,
      data: { ...curB.data, overrides: { '2026-04-13': ovB } },
      fields: { ...curB.fields, overrides: hlcB.tick() },
      updatedAt: 2100,
    });

    await engineA.syncNow();
    await engineB.syncNow();
    await engineA.syncNow();

    const finalA = storeA.getState().records.get(apptId) as AppointmentRecord;
    const finalB = storeB.getState().records.get(apptId) as AppointmentRecord;
    expect(finalA.data.overrides['2026-04-06']?.status).toBe('anulata');
    expect(finalA.data.overrides['2026-04-13']?.startTime).toBe('16:00');
    expect(finalB.data.overrides).toEqual(finalA.data.overrides);
  });

  it('saveQueue rebaseLocal merges appointment overrides across tabs and observes override HLCs', async () => {
    const clientId = await createClientRecord(makeClientInput({ code: 'TB' }), server);
    const apptId = createAppointmentRecord({
      clientId,
      date: '2026-04-06',
      startTime: '10:00',
      series: { freq: 'weekly', until: null, count: 4 },
    });
    await saveQueue.flush();
    const base = must(selectAppointment(useEntities.getState(), apptId));

    // Tab A writes override for 2026-04-06 into IndexedDB with a future HLC
    const futureFieldHlc = `${String(Date.now() + 60_000).padStart(15, '0')}-00001-tabA`;
    const futureOverrideHlc = `${String(Date.now() + 120_000).padStart(15, '0')}-00005-tabA`;
    const tabARecord: AppointmentRecord = {
      ...base,
      data: {
        ...base.data,
        overrides: { '2026-04-06': { status: 'confirmata', hlc: futureOverrideHlc } },
      },
      fields: { ...base.fields, overrides: futureFieldHlc },
      updatedAt: 5000,
    };
    const row = must(await localDb.records.get(apptId));
    await localDb.records.put({
      ...row,
      env: await vault.encrypt(apptId, tabARecord),
    });

    // Tab B (holding stale base) edits 2026-04-13 and flushes
    updateAppointmentOccurrence(apptId, '2026-04-13', { startTime: '14:00' });
    await saveQueue.flush();

    const merged = must(selectAppointment(useEntities.getState(), apptId));
    expect(merged.data.overrides['2026-04-06']?.status).toBe('confirmata');
    expect(merged.data.overrides['2026-04-13']?.startTime).toBe('14:00');
    expect(merged.fields.overrides).toBe(futureFieldHlc);
    // vault.hlc observed futureOverrideHlc so next tick is strictly greater
    expect(vault.hlc.tick() > futureOverrideHlc).toBe(true);
  });

  it('resolves long-text conflict on appointment note via resolveConflict', () => {
    const clientId = uuid7();
    useEntities.getState().create('client', clientId, {
      ...makeClientInput({ code: 'CF' }),
      number: 1,
      numberProvisional: false,
    });
    const apptId = createAppointmentRecord({
      clientId,
      date: '2026-04-10',
      startTime: '09:00',
      note: 'Notă curentă',
    });
    const rec = must(selectAppointment(useEntities.getState(), apptId));
    useEntities.getState().hydrate([
      {
        ...rec,
        conflicts: [{ field: 'note', value: 'Notă paralelă', hlc: '0001-rem', detectedAt: 500 }],
      },
    ]);

    useEntities.getState().resolveConflict(apptId, 'note', '0001-rem', 'append_both');
    const resolved = must(selectAppointment(useEntities.getState(), apptId));
    expect(resolved.data.note).toBe('Notă curentă\n\nNotă paralelă');
    expect(resolved.conflicts).toEqual([]);
  });

  it('blocks reassignment on direct, recurring and reverse links while keeping unlinked bookings editable', async () => {
    const a = await createClientRecord(makeClientInput(), server);
    const b = await createClientRecord(makeClientInput({ code: 'CD' }), server);
    const date = '2026-04-06';
    const booking = { clientId: a, date, startTime: '10:00' };
    const single = createAppointmentRecord(booking);
    const weekly = createAppointmentRecord({
      ...booking,
      series: { freq: 'weekly', until: null, count: 3 },
    });
    const reverse = createAppointmentRecord(booking);
    const plain = createAppointmentRecord(booking);
    const direct = await createSessionRecord(a, undefined, server);
    const exception = await createSessionRecord(a, undefined, server);
    await createSessionRecord(a, { appointmentId: reverse }, server);
    updateAppointmentSeries(single, { sessionId: direct });
    updateAppointmentOccurrence(weekly, '2026-04-13', { sessionId: exception });
    for (const id of [single, weekly, reverse]) {
      const before = must(selectAppointment(useEntities.getState(), id));
      expect(hasLinkedSession(before)).toBe(true);
      expect(() => updateAppointmentSeries(id, { clientId: b, sessionId: null })).toThrow(
        'appointment-client-mismatch',
      );
      expect(selectAppointment(useEntities.getState(), id)).toBe(before);
    }
    updateAppointmentSeries(plain, { clientId: b });
    expect(selectAppointment(useEntities.getState(), plain)?.data.clientId).toBe(b);
  });

  it('refuses to write or open a different client’s protocol even with inconsistent synced data', async () => {
    const a = await createClientRecord(makeClientInput(), server);
    const b = await createClientRecord(makeClientInput({ code: 'CD' }), server);
    const other = await createSessionRecord(b, undefined, server);
    const date = '2026-04-06';
    for (const series of [null, { freq: 'weekly' as const, count: 3, until: null }]) {
      const id = createAppointmentRecord({ clientId: a, date, startTime: '10:00', series });
      expect(() => updateAppointmentSeries(id, { sessionId: other })).toThrow(
        'appointment-client-mismatch',
      );
      expect(() => updateAppointmentOccurrence(id, date, { sessionId: other })).toThrow(
        'appointment-client-mismatch',
      );
      useEntities
        .getState()
        .put(
          'appointment',
          id,
          series
            ? { overrides: { [date]: { sessionId: other, hlc: vault.hlc.tick() } } }
            : { sessionId: other },
        );
      const before = must(selectAppointment(useEntities.getState(), id));
      const occ = must(expandAppointmentOccurrences(id, before.data, date, date)[0]);
      await expect(markAttendanceAndOpenProtocol(occ, undefined, server)).rejects.toThrow(
        'appointment-client-mismatch',
      );
      await expect(
        markAttendanceAndOpenProtocol({ ...occ, clientId: b }, undefined, server),
      ).rejects.toThrow('appointment-client-mismatch');
      expect(selectAppointment(useEntities.getState(), id)).toBe(before);
    }
    // A remote merge can also leave only a reverse link pointing to the wrong client's booking.
    const reverseId = createAppointmentRecord({ clientId: a, date, startTime: '12:00' });
    useEntities.getState().put('session', other, { appointmentId: reverseId });
    const reverse = must(selectAppointment(useEntities.getState(), reverseId));
    const reverseOcc = must(expandAppointmentOccurrences(reverseId, reverse.data, date, date)[0]);
    await expect(markAttendanceAndOpenProtocol(reverseOcc, undefined, server)).rejects.toThrow(
      'appointment-client-mismatch',
    );
    expect(selectAllSessions(useEntities.getState())).toHaveLength(1);
  });

  it('stops if sync reassigns the appointment while reserving a protocol number', async () => {
    const a = await createClientRecord(makeClientInput(), server);
    const b = await createClientRecord(makeClientInput({ code: 'CD' }), server);
    const date = '2026-04-06';
    const id = createAppointmentRecord({ clientId: a, date, startTime: '10:00' });
    const row = must(selectAppointment(useEntities.getState(), id));
    const occ = must(expandAppointmentOccurrences(id, row.data, date, date)[0]);
    const duringSync = {
      post: vi.fn().mockImplementation(async () => {
        updateAppointmentSeries(id, { clientId: b });
        return { value: 5 };
      }),
    };
    await expect(markAttendanceAndOpenProtocol(occ, undefined, duringSync)).rejects.toThrow(
      'appointment-client-mismatch',
    );
    expect(selectAllSessions(useEntities.getState())).toHaveLength(0);
    expect(selectAppointment(useEntities.getState(), id)?.data).toMatchObject({
      clientId: b,
      status: 'programata',
      sessionId: null,
    });
  });

  it('uses the booked duration for a single appointment, the series and a moved exception', async () => {
    useEntities.getState().put('profile', PROFILE_ID, { defaultDurationMin: 50 });
    const clientId = await createClientRecord(makeClientInput(), server);
    const single = createAppointmentRecord({
      clientId,
      date: '2026-04-10',
      startTime: '10:00',
      durationMin: 75,
    });
    const weekly = createAppointmentRecord({
      clientId,
      date: '2026-04-13',
      startTime: '11:00',
      durationMin: 60,
      series: { freq: 'weekly', count: 3, until: null },
    });
    updateAppointmentOccurrence(weekly, '2026-04-20', { date: '2026-04-21', durationMin: 90 });

    async function open(id: string, date: string) {
      const { data } = must(selectAppointment(useEntities.getState(), id));
      const occurrence = must(expandAppointmentOccurrences(id, data, date, date)[0]);
      return markAttendanceAndOpenProtocol(occurrence, undefined, server);
    }

    const singleSession = await open(single, '2026-04-10');
    const changed = await open(weekly, '2026-04-21');
    const regular = await open(weekly, '2026-04-27');
    const unbooked = await createSessionRecord(clientId, undefined, server);
    const duration = (sessionId: string) =>
      must(selectSession(useEntities.getState(), sessionId)).data.durationMin;
    expect(duration(singleSession)).toBe(75);
    expect(duration(changed)).toBe(90);
    expect(duration(regular)).toBe(60);
    expect(duration(unbooked)).toBe(50);
    updateAppointmentSeries(single, { durationMin: 30 });
    expect(duration(await open(single, '2026-04-10'))).toBe(75);
  });

  it('markAttendanceAndOpenProtocol is idempotent, links sessionId on single & recurring, recreates after deletion, and guards epoch/isActive', async () => {
    const clientId = await createClientRecord(makeClientInput({ code: 'PR' }), server);

    // 1. Single appointment
    const singleId = createAppointmentRecord({
      clientId,
      date: '2026-04-10',
      startTime: '10:00',
    });
    const singleRec = must(selectAppointment(useEntities.getState(), singleId));
    const singleOcc = must(
      expandAppointmentOccurrences(singleId, singleRec.data, '2026-04-10', '2026-04-10')[0],
    );

    const sessionId1 = await markAttendanceAndOpenProtocol(singleOcc, undefined, server);
    expect(selectAllSessions(useEntities.getState())).toHaveLength(1);
    expect(selectSession(useEntities.getState(), sessionId1)?.data).toMatchObject({
      clientId,
      date: '2026-04-10',
      appointmentId: singleId,
    });
    expect(selectAppointment(useEntities.getState(), singleId)?.data).toMatchObject({
      status: 'efectuata',
      sessionId: sessionId1,
    });

    // Idempotent second call (even with stale occ.sessionId = null!) returns same sessionId without duplicating
    const sessionIdAgain = await markAttendanceAndOpenProtocol(singleOcc, undefined, server);
    expect(sessionIdAgain).toBe(sessionId1);
    expect(selectAllSessions(useEntities.getState())).toHaveLength(1);

    // If linked session was deleted, creates a fresh session and updates appointment.sessionId
    useEntities.getState().remove('session', sessionId1);
    const updatedSingleRec = must(selectAppointment(useEntities.getState(), singleId));
    const occWithDeletedSession = must(
      expandAppointmentOccurrences(singleId, updatedSingleRec.data, '2026-04-10', '2026-04-10')[0],
    );
    const sessionId2 = await markAttendanceAndOpenProtocol(
      occWithDeletedSession,
      undefined,
      server,
    );
    expect(sessionId2).not.toBe(sessionId1);
    expect(selectAppointment(useEntities.getState(), singleId)?.data.sessionId).toBe(sessionId2);

    // 2. Recurring appointment stores sessionId per originalDate in overrides
    const recId = createAppointmentRecord({
      clientId,
      date: '2026-04-06',
      startTime: '11:00',
      series: { freq: 'weekly', until: null, count: 4 },
    });
    const rec = must(selectAppointment(useEntities.getState(), recId));
    const recOcc = must(
      expandAppointmentOccurrences(recId, rec.data, '2026-04-13', '2026-04-13')[0],
    );
    const recSessionId = await markAttendanceAndOpenProtocol(recOcc, undefined, server);
    const recAfter = must(selectAppointment(useEntities.getState(), recId));
    expect(recAfter.data.overrides['2026-04-13']).toMatchObject({
      status: 'efectuata',
      sessionId: recSessionId,
    });
    expect(recAfter.data.sessionId).toBeNull();

    // Idempotent on recurring occurrence
    const recSessionAgain = await markAttendanceAndOpenProtocol(recOcc, undefined, server);
    expect(recSessionAgain).toBe(recSessionId);

    // 3. Guards isActive() returning false
    await expect(
      markAttendanceAndOpenProtocol(
        { ...recOcc, originalDate: '2026-04-20', effectiveDate: '2026-04-20', sessionId: null },
        { isActive: () => false },
        server,
      ),
    ).rejects.toThrow('expired');
  });

  it('markAttendanceAndOpenProtocol leaves appointment status and sessionId untouched when createSessionRecord fails', async () => {
    const clientId = await createClientRecord(makeClientInput({ code: 'ER' }), server);
    const failingApi = {
      post: vi.fn().mockRejectedValue(new ApiError(429, 'rate_limited')),
    };

    const singleId = createAppointmentRecord({
      clientId,
      date: '2026-04-10',
      startTime: '10:00',
      status: 'confirmata',
    });
    const singleRec = must(selectAppointment(useEntities.getState(), singleId));
    const singleOcc = must(
      expandAppointmentOccurrences(singleId, singleRec.data, '2026-04-10', '2026-04-10')[0],
    );

    await expect(markAttendanceAndOpenProtocol(singleOcc, undefined, failingApi)).rejects.toThrow(
      ApiError,
    );
    expect(selectAppointment(useEntities.getState(), singleId)?.data).toMatchObject({
      status: 'confirmata',
      sessionId: null,
    });

    const recId = createAppointmentRecord({
      clientId,
      date: '2026-04-06',
      startTime: '11:00',
      status: 'programata',
      series: { freq: 'weekly', until: null, count: 4 },
    });
    const rec = must(selectAppointment(useEntities.getState(), recId));
    const recOcc = must(
      expandAppointmentOccurrences(recId, rec.data, '2026-04-13', '2026-04-13')[0],
    );

    await expect(markAttendanceAndOpenProtocol(recOcc, undefined, failingApi)).rejects.toThrow(
      ApiError,
    );
    const recAfter = must(selectAppointment(useEntities.getState(), recId));
    expect(recAfter.data.status).toBe('programata');
    expect(recAfter.data.overrides['2026-04-13']).toBeUndefined();
    expect(recAfter.data.sessionId).toBeNull();
  });

  it('deleteClientCascade tombstones client, sessions AND appointments, and reports pending if an appointment fails to flush', async () => {
    const c1 = await createClientRecord(makeClientInput({ code: 'C1' }), server);
    const c2 = await createClientRecord(makeClientInput({ code: 'C2' }), server);

    const s1 = await createSessionRecord(c1, undefined, server);
    const a1 = createAppointmentRecord({ clientId: c1, date: '2026-04-10', startTime: '09:00' });
    const a2 = createAppointmentRecord({ clientId: c1, date: '2026-04-11', startTime: '10:00' });
    const aOther = createAppointmentRecord({
      clientId: c2,
      date: '2026-04-12',
      startTime: '11:00',
    });
    await saveQueue.flush();

    const status = await deleteClientCascade(c1);
    expect(status).toBe('deleted');
    expect(selectClient(useEntities.getState(), c1)).toBeUndefined();
    expect(selectSession(useEntities.getState(), s1)).toBeUndefined();
    expect(selectAppointmentsForClient(useEntities.getState(), c1)).toHaveLength(0);
    expect((await localDb.records.get(c1))?.deleted).toBe(true);
    expect((await localDb.records.get(s1))?.deleted).toBe(true);
    expect((await localDb.records.get(a1))?.deleted).toBe(true);
    expect((await localDb.records.get(a2))?.deleted).toBe(true);

    // Other client's appointment untouched
    expect(selectAppointment(useEntities.getState(), aOther)).toBeDefined();
    expect((await localDb.records.get(aOther))?.deleted).toBe(false);

    // Pending status if an appointment fails to write
    vi.spyOn(localDb.records, 'put').mockRejectedValueOnce(Error('quota'));
    const pendingStatus = await deleteClientCascade(c2);
    expect(pendingStatus).toBe('pending');
  });
});
