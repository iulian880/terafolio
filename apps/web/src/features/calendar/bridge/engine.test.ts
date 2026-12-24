import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_DEFAULTS,
  expandAppointmentOccurrences,
  uuid7,
  type CalendarAction,
  type CalendarEvent,
  type CalendarReply,
} from '@terafolio/shared';
import {
  createAppointmentRecord,
  deleteAppointmentOccurrence,
  deleteAppointmentRecord,
  updateAppointmentOccurrence,
  updateAppointmentSeries,
  type CreateAppointmentInput,
} from '../../../local/appointments';
import { localDb, wipeLocal } from '../../../local/db';
import { loadAll, selectAppointment, useEntities } from '../../../local/entities';
import { saveQueue } from '../../../local/save-queue';
import { vault } from '../../../local/vault';
import { useSyncStatus } from '../../../sync/status';
import {
  applySuggestion,
  syncCalendar,
  type CalendarBridgeOptions,
  type ManagedLink,
} from './engine';
import { exportWindow, importWindow } from './timing';

function must<T>(value: T | undefined): T {
  if (value === undefined) throw Error('missing');
  return value;
}
const secret = '1a'.repeat(16);
const first = '2026-03-23';
const second = '2026-03-30';
const clientId = uuid7();
const weekly = { freq: 'weekly' as const, until: null, count: 3 };
function book(input: Partial<CreateAppointmentInput> = {}) {
  return createAppointmentRecord({
    clientId,
    date: first,
    startTime: '10:00',
    durationMin: 50,
    note: 'personal-appointment',
    ...input,
  });
}
const appointment = (id: string) => must(selectAppointment(useEntities.getState(), id)).data;
const moved = { start: '2026-03-31T09:00:00.000Z', end: '2026-03-31T10:00:00.000Z' };

class Provider {
  links: ManagedLink[] = [];
  calls: CalendarAction[] = [];
  events = new Map<string, CalendarEvent>();
  busy: { start: string; end: string }[] = [];
  checkpoints = 0;
  sequence = 0;
  request = async (action: CalendarAction): Promise<CalendarReply> => {
    this.calls.push(action);
    if (action.op === 'list')
      return {
        kind: 'list',
        events: [...this.events.values()].map((e) => ({ ...e })),
        busy: this.busy,
      };
    if ((this.events.get(action.key)?.etag ?? null) !== action.etag) throw Error('conflict');
    if (action.op === 'delete') {
      this.events.delete(action.key);
      return { kind: 'deleted' };
    }
    const event = {
      key: action.key,
      start: action.start,
      end: action.end,
      etag: 'E' + ++this.sequence,
    };
    this.events.set(action.key, event);
    return { kind: 'put', event };
  };
  opts(): CalendarBridgeOptions {
    return {
      secret,
      links: this.links,
      request: this.request,
      current: () => true,
      checkpoint: async (links) => {
        this.links = links;
        this.checkpoints++;
      },
    };
  }
  async sync() {
    await saveQueue.flush();
    return syncCalendar(this.opts());
  }
  link(date = first) {
    return must(this.links.find((entry) => entry.originalDate === date));
  }
  move(key: string, when = moved) {
    this.events.set(key, { ...must(this.events.get(key)), ...when, etag: 'E' + ++this.sequence });
  }
}

describe('calendar bridge · synthetic provider', () => {
  let provider: Provider;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-20T08:00:00Z'));
    provider = new Provider();
    await vault.unlock({
      userId: 'calendar-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    useSyncStatus.setState({ state: 'idle', lastSyncAt: Date.now(), pending: 0, oversized: false });
    useEntities.getState().create('client', clientId, {
      ...CLIENT_DEFAULTS,
      number: 1,
      numberProvisional: false,
      code: 'ac',
      displayName: 'personal-name',
      notes: 'personal-notes',
      startDate: '2026-01-01',
    });
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await vault.lock();
    await wipeLocal();
    useSyncStatus.setState(useSyncStatus.getInitialState(), true);
  });
  it('sends only opaque device-bound keys, UTC timings, the code and conditional ETags', async () => {
    const id = book({ status: 'confirmata' });
    book({ date: '2026-03-19' });
    book({ date: '2026-05-20' });
    book({ date: '2026-05-19', status: 'anulata' });
    book({ date: '2026-05-19', status: 'neprezentare' });
    expect((await provider.sync()).pushed).toBe(1);
    const { key, etag } = provider.link();
    expect(key).toMatch(/^[a-f0-9]{32}$/);
    expect(provider.calls).toEqual([
      { op: 'list', from: '2026-03-19T22:00:00.000Z', to: '2026-05-19T21:00:00.000Z' },
      {
        op: 'put',
        key,
        etag: null,
        start: '2026-03-23T08:00:00.000Z',
        end: '2026-03-23T08:50:00.000Z',
        clientCode: 'AC',
      },
    ]);
    for (const value of [id, clientId, secret, 'personal-'])
      expect(JSON.stringify(provider.calls)).not.toContain(value);
    expect((await provider.sync()).pushed).toBe(0);
    const same = new Provider();
    await same.sync();
    expect(same.link().key).toBe(key);
    const other = new Provider();
    await syncCalendar({ ...other.opts(), secret: 'b0'.repeat(16) });
    expect(other.link().key).not.toBe(key);

    updateAppointmentSeries(id, { date: second });
    await provider.sync();
    expect(provider.calls.at(-1)).toEqual({
      op: 'put',
      key,
      etag,
      start: '2026-03-30T07:00:00.000Z',
      end: '2026-03-30T07:50:00.000Z',
      clientCode: 'AC',
    });
    useEntities.getState().put('client', clientId, { code: 'AȘ' });
    expect((await provider.sync()).pushed).toBe(1);
    expect(provider.calls.at(-1)).toMatchObject({ op: 'put', key, clientCode: 'AȘ' });
    expect(provider.events.size).toBe(1);
    useEntities.getState().put('client', clientId, { code: 'A\u202EB' });
    expect(await provider.sync()).toMatchObject({ pushed: 0, removed: 0, conflicts: 1 });
  });
  it('requests approval and patches only the changed exception, retaining its note and session', async () => {
    const id = book({ series: weekly });
    const sessionId = uuid7();
    useEntities.getState().put('appointment', id, {
      overrides: {
        [second]: {
          hlc: vault.hlc.tick(),
          sessionId,
          note: 'exception-note',
          status: 'confirmata',
        },
      },
    });
    expect((await provider.sync()).pushed).toBe(3);
    expect(provider.link(second).start).toBe('2026-03-30T07:00:00.000Z');
    const { key } = provider.link(second);
    provider.move(key);
    const result = await provider.sync();
    expect(result).toMatchObject({ pushed: 0, removed: 0, conflicts: 0 });
    const suggestion = must(result.suggestions[0]);
    expect(suggestion).toMatchObject({
      kind: 'move',
      local: { start: second + 'T10:00:00' },
      remote: { start: '2026-03-31T12:00:00' },
      blocked: false,
    });
    expect(appointment(id).overrides[second]?.date).toBeUndefined();
    await applySuggestion(provider.opts(), suggestion, 'remote');
    expect(appointment(id)).toMatchObject({
      date: first,
      series: weekly,
      note: 'personal-appointment',
      overrides: {
        [second]: {
          sessionId,
          note: 'exception-note',
          date: '2026-03-31',
          startTime: '12:00',
          durationMin: 60,
          status: 'confirmata',
        },
      },
    });
    expect(provider.link(second).key).toBe(key);
    expect((await provider.sync()).suggestions).toEqual([]);
    provider.events.delete(key);
    const cancellation = must((await provider.sync()).suggestions[0]);
    expect(cancellation.kind).toBe('cancel');
    expect(appointment(id).overrides[second]?.status).toBe('confirmata');
    await applySuggestion(provider.opts(), cancellation, 'remote');
    expect(appointment(id).overrides[second]).toMatchObject({
      status: 'anulata',
      sessionId,
      note: 'exception-note',
    });
    expect(provider.links).toHaveLength(2);
    expect(await provider.sync()).toMatchObject({ suggestions: [], pushed: 0, removed: 0 });
  });
  it('lets the therapist review two independent exceptions of the same weekly series', async () => {
    const id = book({ series: weekly });
    await provider.sync();
    provider.events.delete(provider.link().key);
    provider.move(provider.link(second).key);
    const result = await provider.sync();
    expect(result.suggestions).toHaveLength(2);
    for (const change of result.suggestions)
      await applySuggestion(provider.opts(), change, 'remote');
    expect(appointment(id).overrides[first]?.status).toBe('anulata');
    expect(appointment(id).overrides[second]?.date).toBe('2026-03-31');
  });
  it('never overwrites concurrent edits silently and rechecks provider and local revisions before approval', async () => {
    const id = book();
    await provider.sync();
    const { key } = provider.link();
    updateAppointmentSeries(id, { startTime: '11:00' });
    provider.move(key);
    const result = await provider.sync();
    expect(result).toMatchObject({ pushed: 0, conflicts: 1 });
    const firstChange = must(result.suggestions[0]);
    expect(firstChange.conflict).toBe(true);
    provider.move(key);
    await expect(applySuggestion(provider.opts(), firstChange, 'remote')).rejects.toThrow('stale');
    const next = must((await provider.sync()).suggestions[0]);
    updateAppointmentSeries(id, { note: 'private-new' });
    await saveQueue.flush();
    await expect(applySuggestion(provider.opts(), next, 'local')).rejects.toThrow('stale');
    const final = must((await provider.sync()).suggestions[0]);
    await applySuggestion(provider.opts(), final, 'local');
    expect(provider.calls.at(-1)).toMatchObject({
      op: 'put',
      key,
      etag: final.event?.etag,
      start: '2026-03-23T09:00:00.000Z',
    });
    provider.events.delete(key);
    const cancel = must((await provider.sync()).suggestions[0]);
    await applySuggestion(provider.opts(), cancel, 'local');
    expect(provider.calls.at(-1)).toMatchObject({ op: 'put', key, etag: null });
    expect(appointment(id).note).toBe('private-new');
  });
  it('blocks unsupported, overlapping and completed imports, including overlaps discovered after preview', async () => {
    const id = book();
    await provider.sync();
    const { key } = provider.link();
    provider.move(key);
    const preview = must((await provider.sync()).suggestions[0]);
    provider.busy = [moved];
    await expect(applySuggestion(provider.opts(), preview, 'remote')).rejects.toThrow('conflict');
    expect((await provider.sync()).busy).toEqual([
      { start: '2026-03-31T12:00:00', end: '2026-03-31T13:00:00' },
    ]);
    provider.busy = [];
    book({ date: '2026-03-31', startTime: '12:15' });
    await saveQueue.flush();
    await expect(applySuggestion(provider.opts(), preview, 'remote')).rejects.toThrow('conflict');
    expect(appointment(id).date).toBe(first);
    provider.move(key, { start: '2026-03-25T10:00:00.000Z', end: '2026-03-25T10:05:00.000Z' });
    expect((await provider.sync()).suggestions[0]?.blocked).toBe(true);
    updateAppointmentSeries(id, { status: 'efectuata' });
    provider.events.delete(key);
    const cancellation = must((await provider.sync()).suggestions[0]);
    expect(cancellation.blocked).toBe(true);
    await expect(applySuggestion(provider.opts(), cancellation, 'remote')).rejects.toThrow(
      'conflict',
    );
    expect(appointment(id).status).toBe('efectuata');
  });
  it('requires explicit in-range cancellations or acknowledged tombstones for conditional deletions', async () => {
    const id = book({ series: weekly });
    const single = book({ date: '2026-05-19' });
    expect((await provider.sync()).pushed).toBe(4);
    const exception = provider.link(second);
    const row = must(expandAppointmentOccurrences(id, appointment(id), second, second)[0]);
    expect(deleteAppointmentOccurrence(row)).toBe(true);
    updateAppointmentOccurrence(id, first, { status: 'anulata' });
    provider.move(provider.link().key);
    deleteAppointmentRecord(single);
    expect(await provider.sync()).toMatchObject({ removed: 1, conflicts: 1 });
    expect(provider.calls.at(-1)).toEqual({
      op: 'delete',
      key: exception.key,
      etag: exception.etag,
    });
    expect(provider.events.size).toBe(3);
    await localDb.records.update(single, { dirty: 0, seq: 4 });
    expect((await provider.sync()).removed).toBe(1);
    expect(provider.events.size).toBe(2);
    vi.setSystemTime(new Date('2026-04-04T08:00:00Z'));
    expect((await provider.sync()).removed).toBe(0);
    expect(provider.links).toHaveLength(1);
    expect(provider.events.size).toBe(2);
  });
  it('does not delete on empty replica, pending sync, wrong binding or changed vault', async () => {
    book({ series: weekly });
    await provider.sync();
    useEntities.getState().reset();
    expect((await provider.sync()).removed).toBe(0);
    await loadAll();
    await expect(syncCalendar({ ...provider.opts(), secret: 'b0'.repeat(16) })).rejects.toThrow(
      'invalid',
    );
    let current = true;
    await expect(
      syncCalendar({
        ...provider.opts(),
        current: () => current,
        request: async (a) => {
          current = false;
          return provider.request(a);
        },
      }),
    ).rejects.toThrow('stale');
    useSyncStatus.setState({ lastSyncAt: null });
    await expect(provider.sync()).rejects.toThrow('not-ready');
    expect(provider.events.size).toBe(3);
  });
  it('refuses another device’s managed keys before creating duplicates, deleting or applying a move', async () => {
    const id = book({ series: weekly });
    await provider.sync();
    const before = [...provider.events.values()];
    provider.calls = [];
    await expect(
      syncCalendar({ ...provider.opts(), secret: 'b0'.repeat(16), links: [] }),
    ).rejects.toThrow('foreign-calendar');
    expect(provider.calls.map((a) => a.op)).toEqual(['list']);
    expect([...provider.events.values()]).toEqual(before);
    provider.move(provider.link().key);
    const move = must((await provider.sync()).suggestions[0]);
    const foreign = 'c1'.repeat(16);
    provider.events.set(foreign, { key: foreign, etag: 'E100', ...moved });
    provider.calls = [];
    await expect(applySuggestion(provider.opts(), move, 'remote')).rejects.toThrow(
      'foreign-calendar',
    );
    expect(appointment(id).overrides[first]).toBeUndefined();
    updateAppointmentOccurrence(id, second, { status: 'anulata' });
    book({ date: '2026-03-26' });
    await expect(provider.sync()).rejects.toThrow('foreign-calendar');
    expect(provider.calls.map((a) => a.op)).toEqual(['list', 'list']);
  });
  it('keeps keyed dates through changes between single, weekly and biweekly bookings', async () => {
    const id = book();
    await provider.sync();
    const original = provider.link().key;
    updateAppointmentSeries(id, { series: { ...weekly, count: 8 } });
    expect(await provider.sync()).toMatchObject({ pushed: 7, conflicts: 0, removed: 0 });
    expect(provider.link()).toMatchObject({ key: original, recurring: true });
    updateAppointmentSeries(id, { series: weekly });
    expect(await provider.sync()).toMatchObject({ pushed: 0, conflicts: 0, removed: 5 });
    expect(provider.events.size).toBe(3);
    const third = provider.link('2026-04-06');
    updateAppointmentSeries(id, { series: { freq: 'biweekly', count: null, until: '2026-04-06' } });
    expect(await provider.sync()).toMatchObject({ pushed: 0, conflicts: 0, removed: 1 });
    expect(provider.events.size).toBe(2);
    updateAppointmentSeries(id, { series: null, date: '2026-04-06' });
    expect(await provider.sync()).toMatchObject({ pushed: 0, conflicts: 0, removed: 1 });
    expect(provider.link('2026-04-06')).toMatchObject({ key: third.key, recurring: false });
    expect(provider.events.size).toBe(1);
    updateAppointmentSeries(id, { date: '2026-04-08' });
    expect(await provider.sync()).toMatchObject({ pushed: 1, conflicts: 0, removed: 0 });
    expect(provider.events.get(third.key)?.start).toBe('2026-04-08T07:00:00.000Z');
  });
  it('defers removing old dates until the remaining single booking is resolved', async () => {
    const id = book({ series: weekly });
    await provider.sync();
    provider.events.delete(provider.link().key);
    updateAppointmentSeries(id, { series: null });
    const result = await provider.sync();
    expect(result.removed).toBe(0);
    expect(provider.events.size).toBe(2);
    await applySuggestion(provider.opts(), must(result.suggestions[0]), 'local');
    expect((await provider.sync()).removed).toBe(2);
    expect(provider.events.size).toBe(1);
  });
  it('retains a moved exception outside the horizon and skips externally changed or completed dates', async () => {
    const id = book({ series: { ...weekly, count: 4 } });
    updateAppointmentOccurrence(id, '2026-04-06', { status: 'efectuata' });
    await provider.sync();
    provider.move(provider.link('2026-04-13').key);
    updateAppointmentOccurrence(id, second, { date: '2026-06-15' });
    updateAppointmentSeries(id, { series: { ...weekly, count: 2 } });
    expect(await provider.sync()).toMatchObject({ pushed: 0, conflicts: 1, removed: 0 });
    expect(provider.events.size).toBe(4);
    updateAppointmentSeries(id, { date: '2026-03-24' });
    expect(await provider.sync()).toMatchObject({ pushed: 2, conflicts: 1, removed: 2 });
    expect(provider.events.size).toBe(4);
  });
  it('resumes from checkpoints after a failed write and limits changes to thirty per sync', async () => {
    for (let i = 0; i < 32; i++) book();
    await saveQueue.flush();
    await expect(
      syncCalendar({
        ...provider.opts(),
        request: async (a) => {
          if (a.op === 'put' && provider.events.size === 1) throw Error('offline');
          return provider.request(a);
        },
      }),
    ).rejects.toThrow('offline');
    expect(provider.checkpoints).toBe(1);
    expect(await provider.sync()).toMatchObject({ pushed: 30, more: true });
    expect(provider.checkpoints).toBe(31);
    expect(await provider.sync()).toMatchObject({ pushed: 1, more: false });
    expect(provider.checkpoints).toBe(32);
    expect(provider.events.size).toBe(32);
  });
  it('rejects gaps, repeated hours, DST-spanning appointments and non-minute precision', () => {
    for (const effectiveDate of ['2026-03-29', '2026-10-25']) {
      expect(exportWindow({ effectiveDate, startTime: '03:10', durationMin: 20 })).toBeUndefined();
      expect(exportWindow({ effectiveDate, startTime: '02:10', durationMin: 120 })).toBeUndefined();
    }
    expect(
      importWindow({ start: '2026-10-25T01:10:00.000Z', end: '2026-10-25T01:40:00.000Z' }),
    ).toBeUndefined();
    expect(
      importWindow({ start: '2026-04-03T11:10:15.000Z', end: '2026-04-03T11:40:15.000Z' }),
    ).toBeUndefined();
  });
});
