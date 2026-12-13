import { describe, expect, it } from 'vitest';
import {
  CLIENT_DEFAULTS,
  LONG_TEXT_FIELDS,
  type ClientData,
  type RecordPayload,
  type SessionData,
  type SessionRevision,
} from '@dc/shared';
import { merge3 } from './merge';

function record(note: string, stamp: string): RecordPayload<{ note: string }> {
  return {
    kind: 'profile',
    id: 'id',
    data: { note },
    fields: { note: stamp },
    conflicts: [],
    deletedHlc: null,
    createdAt: 1,
    updatedAt: 2,
  };
}
const base = record('A', '1');

it.each([
  ['remote only', 'A', 'B', '3', '2', 'B', 0],
  ['local only', 'B', 'A', '2', '3', 'B', 0],
  ['both the same', 'B', 'B', '2', '3', 'B', 0],
  ['short text', 'L', 'R', '2', '3', 'R', 0],
  ['remote newer', 'L', 'R', '2', '3', 'R', 1],
  ['local newer', 'L', 'R', '3', '2', 'L', 1],
] as const)('%s', (name, left, right, l, r, value, count) => {
  const result = merge3(
    base,
    record(left, l),
    record(right, r),
    name === 'short text' ? [] : ['note'],
    10,
  );
  expect(result.data.note).toBe(value);
  expect(result.fields.note).toBe('3');
  expect(result.conflicts).toHaveLength(count);
  if (count)
    expect(result.conflicts[0]).toEqual({
      field: 'note',
      value: l > r ? right : left,
      hlc: '2',
      detectedAt: 10,
    });
});

it('treats independent creations as concurrent and unions conflicts by field and HLC', () => {
  const a = record('A', '2');
  const b = record('B', '3');
  b.conflicts.push({ field: 'old', value: 'earlier', hlc: '1', detectedAt: 3 });
  const first = merge3(null, a, b, ['note'], 7);
  const second = merge3(null, first, a, ['note'], 8);
  expect(first.conflicts).toHaveLength(2);
  expect(second.conflicts).toEqual(first.conflicts);
});

it('only a deletion newer than the edits on the other side wins', () => {
  const deleted = { ...base, deletedHlc: '3' };
  expect(merge3(base, deleted, record('new', '4'), [], 5).deletedHlc).toBeNull();
  expect(merge3(base, record('new', '3'), deleted, [], 5).deletedHlc).toBeNull();
  expect(merge3(base, deleted, record('old', '2'), [], 5).deletedHlc).toBe('3');
});

describe('Stage 2 merge rules (revisions, editedAfterFinalizeAt, long-text conflicts, conflict resolution)', () => {
  function rev(id: string, savedAt: number, q1 = ''): SessionRevision {
    return {
      id,
      savedAt,
      deviceId: 'dev-a',
      date: '2026-04-02',
      q1,
      q2: '',
      q3: '',
      q4: '',
      q5: '',
    };
  }

  function sessionRecord(
    dataOverrides: Partial<SessionData> = {},
    fieldOverrides: Record<string, string> = {},
    conflicts: RecordPayload<SessionData, 'session'>['conflicts'] = [],
  ): RecordPayload<SessionData, 'session'> {
    const data: SessionData = {
      clientId: '018f0000-0000-7000-8000-000000000001',
      protocolNo: 1,
      protocolProvisional: false,
      sessionNo: 1,
      date: '2026-04-02',
      durationMin: 50,
      therapistName: 'Ioana Pop',
      clientLabel: '#001 · AB',
      q1: 'Inițial',
      q2: '',
      q3: '',
      q4: '',
      q5: '',
      status: 'finalizata',
      finalizedAt: 1000,
      editedAfterFinalizeAt: null,
      revisions: [],
      supervision: false,
      paymentStatus: 'neplatita',
      paymentMethod: null,
      paymentAmount: 200,
      appointmentId: null,
      ...dataOverrides,
    };
    const fields: Record<string, string> = {};
    for (const key of Object.keys(data)) fields[key] = '1';
    Object.assign(fields, fieldOverrides);
    return {
      kind: 'session',
      id: '018f0000-0000-7000-8000-000000000010',
      data,
      fields,
      conflicts,
      deletedHlc: null,
      createdAt: 100,
      updatedAt: 200,
    };
  }

  function clientRecord(
    dataOverrides: Partial<ClientData> = {},
    fieldOverrides: Record<string, string> = {},
  ): RecordPayload<ClientData, 'client'> {
    const data: ClientData = {
      ...CLIENT_DEFAULTS,
      number: 1,
      numberProvisional: false,
      code: 'AB',
      startDate: '2026-04-01',
      planGoals: 'Obiectiv inițial',
      ...dataOverrides,
    };
    const fields: Record<string, string> = {};
    for (const key of Object.keys(data)) fields[key] = '1';
    Object.assign(fields, fieldOverrides);
    return {
      kind: 'client',
      id: '018f0000-0000-7000-8000-000000000001',
      data,
      fields,
      conflicts: [],
      deletedHlc: null,
      createdAt: 100,
      updatedAt: 200,
    };
  }

  it('unions session revisions[] across two devices without loss, deduplicated, sorted by savedAt ASC then id ASC, without conflicts', () => {
    const rCommon = rev('018f0000-0000-7000-8000-000000000101', 1000, 'comun');
    const rLocalLate = rev('018f0000-0000-7000-8000-000000000104', 3000, 'local-3');
    const rTieB = rev('018f0000-0000-7000-8000-000000000103', 2000, 'tie-b');
    const rTieA = rev('018f0000-0000-7000-8000-000000000102', 2000, 'tie-a');

    const baseSession = sessionRecord({ revisions: [rCommon] });
    const localSession = sessionRecord(
      { revisions: [rCommon, rLocalLate, rTieB] },
      { revisions: '3' },
    );
    const remoteSession = sessionRecord(
      { revisions: [rCommon, rTieA] },
      { revisions: '2' },
    );

    const merged = merge3(baseSession, localSession, remoteSession, LONG_TEXT_FIELDS.session, 5000);
    expect(merged.data.revisions.map((r) => r.id)).toEqual([
      rCommon.id,
      rTieA.id,
      rTieB.id,
      rLocalLate.id,
    ]);
    expect(merged.conflicts).toEqual([]);
    expect(merged.fields.revisions).toBe('3');
  });

  it('merges editedAfterFinalizeAt by taking Math.max of non-null timestamps', () => {
    const baseSession = sessionRecord({ editedAfterFinalizeAt: null });

    const both = merge3(
      baseSession,
      sessionRecord({ editedAfterFinalizeAt: 2500 }, { editedAfterFinalizeAt: '5' }),
      sessionRecord({ editedAfterFinalizeAt: 4000 }, { editedAfterFinalizeAt: '2' }),
      LONG_TEXT_FIELDS.session,
      6000,
    );
    expect(both.data.editedAfterFinalizeAt).toBe(4000);

    const onlyLocal = merge3(
      baseSession,
      sessionRecord({ editedAfterFinalizeAt: 2500 }, { editedAfterFinalizeAt: '2' }),
      sessionRecord({ editedAfterFinalizeAt: null }, { editedAfterFinalizeAt: '5' }),
      LONG_TEXT_FIELDS.session,
      6000,
    );
    expect(onlyLocal.data.editedAfterFinalizeAt).toBe(2500);

    const onlyRemote = merge3(
      baseSession,
      sessionRecord({ editedAfterFinalizeAt: null }, { editedAfterFinalizeAt: '5' }),
      sessionRecord({ editedAfterFinalizeAt: 3100 }, { editedAfterFinalizeAt: '2' }),
      LONG_TEXT_FIELDS.session,
      6000,
    );
    expect(onlyRemote.data.editedAfterFinalizeAt).toBe(3100);
  });

  it('records long-text conflicts on session q1 and client planGoals', () => {
    const baseSession = sessionRecord({ q1: 'Bază' });
    const localSession = sessionRecord({ q1: 'Edit local' }, { q1: '4' });
    const remoteSession = sessionRecord({ q1: 'Edit remote' }, { q1: '3' });
    const mergedSession = merge3(
      baseSession,
      localSession,
      remoteSession,
      LONG_TEXT_FIELDS.session,
      9000,
    );
    expect(mergedSession.data.q1).toBe('Edit local');
    expect(mergedSession.conflicts).toEqual([
      { field: 'q1', value: 'Edit remote', hlc: '3', detectedAt: 9000 },
    ]);

    const baseClient = clientRecord({ planGoals: 'Plan bază' });
    const localClient = clientRecord({ planGoals: 'Plan local' }, { planGoals: '2' });
    const remoteClient = clientRecord({ planGoals: 'Plan remote' }, { planGoals: '5' });
    const mergedClient = merge3(
      baseClient,
      localClient,
      remoteClient,
      LONG_TEXT_FIELDS.client,
      9100,
    );
    expect(mergedClient.data.planGoals).toBe('Plan remote');
    expect(mergedClient.conflicts).toEqual([
      { field: 'planGoals', value: 'Plan local', hlc: '2', detectedAt: 9100 },
    ]);
  });

  it('does not resurrect a conflict from base after local or remote explicitly resolved it', () => {
    const existingConflict = { field: 'q1', value: 'Versiune veche', hlc: '2', detectedAt: 100 };
    const baseWithConflict = sessionRecord({ q1: 'Curent' }, { q1: '3', q2: '1' }, [
      existingConflict,
    ]);

    // Case 1: local resolved conflict (take_conflict / append_both / keep_current) while remote edited q2
    const localResolved = sessionRecord({ q1: 'Rezolvat local' }, { q1: '5', q2: '1' }, []);
    const remoteUnresolved = sessionRecord(
      { q1: 'Curent', q2: 'Editat pe alt dispozitiv' },
      { q1: '3', q2: '4' },
      [existingConflict],
    );

    const mergedLocalWin = merge3(
      baseWithConflict,
      localResolved,
      remoteUnresolved,
      LONG_TEXT_FIELDS.session,
      9500,
    );
    expect(mergedLocalWin.data.q1).toBe('Rezolvat local');
    expect(mergedLocalWin.data.q2).toBe('Editat pe alt dispozitiv');
    expect(mergedLocalWin.conflicts).toEqual([]);

    // Case 2: symmetric — remote resolved conflict while local edited q2
    const mergedRemoteWin = merge3(
      baseWithConflict,
      remoteUnresolved,
      localResolved,
      LONG_TEXT_FIELDS.session,
      9600,
    );
    expect(mergedRemoteWin.data.q1).toBe('Rezolvat local');
    expect(mergedRemoteWin.data.q2).toBe('Editat pe alt dispozitiv');
    expect(mergedRemoteWin.conflicts).toEqual([]);

    // Case 3: local resolved with keep_current (same value as base, newer HLC, removed conflict)
    const localKeepCurrent = sessionRecord({ q1: 'Curent' }, { q1: '5', q2: '1' }, []);
    const mergedKeepCurrent = merge3(
      baseWithConflict,
      localKeepCurrent,
      remoteUnresolved,
      LONG_TEXT_FIELDS.session,
      9700,
    );
    expect(mergedKeepCurrent.conflicts).toEqual([]);
    expect(mergedKeepCurrent.fields.q1).toBe('5');

    // Case 4: neither side resolved conflict from base -> conflict is preserved
    const localStillUnresolved = sessionRecord(
      { q1: 'Curent', q3: 'Alt câmp' },
      { q1: '3', q3: '4' },
      [existingConflict],
    );
    const mergedUnresolved = merge3(
      baseWithConflict,
      localStillUnresolved,
      remoteUnresolved,
      LONG_TEXT_FIELDS.session,
      9800,
    );
    expect(mergedUnresolved.conflicts).toEqual([existingConflict]);

    // Case 5: local resolved old conflict AND remote concurrently edited q1 -> old conflict stays gone, new conflict recorded
    const remoteConcurrentQ1 = sessionRecord(
      { q1: 'Nou text remote' },
      { q1: '6' },
      [existingConflict],
    );
    const mergedNewConflict = merge3(
      baseWithConflict,
      localResolved,
      remoteConcurrentQ1,
      LONG_TEXT_FIELDS.session,
      9900,
    );
    expect(mergedNewConflict.data.q1).toBe('Nou text remote');
    expect(mergedNewConflict.conflicts).toEqual([
      { field: 'q1', value: 'Rezolvat local', hlc: '5', detectedAt: 9900 },
    ]);
  });
});
