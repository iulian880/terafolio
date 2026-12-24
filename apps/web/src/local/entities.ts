import { create } from 'zustand';
import {
  AppointmentDataSchema,
  ClientDataSchema,
  expandAppointmentOccurrences,
  hasRiskSignal,
  SessionDataSchema,
  LONG_TEXT_FIELDS,
  type ConflictEntry,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  type AnyRecordPayload,
  type AppointmentData,
  type ClientData,
  type DocumentData,
  type EntityDataMap,
  type EntityKind,
  type ProfileData,
  type ReceiptData,
  type RecordPayload,
  type ScaleKind,
  type ScaleResultData,
  type SessionData,
  type SessionRevision,
} from '@terafolio/shared';
import { localDb } from './db';
import { vault } from './vault';
import { saveQueue } from './save-queue';

export type Payload = AnyRecordPayload;
export type ClientRecord = RecordPayload<ClientData, 'client'>;
export type SessionRecord = RecordPayload<SessionData, 'session'>;
export type ProfileRecord = RecordPayload<ProfileData, 'profile'>;
export type AppointmentRecord = RecordPayload<AppointmentData, 'appointment'>;
export type ScaleRecord = RecordPayload<ScaleResultData, 'scale'>;
export type DocumentRecord = RecordPayload<DocumentData, 'document'>;
export type ReceiptRecord = RecordPayload<ReceiptData, 'receipt'>;
export type ConflictResolution = 'keep_current' | 'take_conflict' | 'append_both';

export function conflictTexts(record: Payload, { field, value }: ConflictEntry) {
  if (!LONG_TEXT_FIELDS[record.kind].includes(field) || typeof value !== 'string') return;
  const current = (record.data as Record<string, unknown>)[field];
  if (typeof current !== 'string') return;
  const schema =
    record.kind === 'session'
      ? SessionDataSchema
      : record.kind === 'appointment'
        ? AppointmentDataSchema
        : ClientDataSchema;
  const valid = (text: string) => schema.safeParse({ ...record.data, [field]: text }).success;
  if (!valid(value)) return;
  const combined = [current, value].filter((text) => text.trim()).join('\n\n');
  return { current, parallel: value, combined: valid(combined) ? combined : undefined };
}

export interface EntitiesState {
  records: Map<string, AnyRecordPayload>;
}

interface Entities extends EntitiesState {
  create: <K extends EntityKind>(
    kind: K,
    id: string,
    data: EntityDataMap[K],
  ) => RecordPayload<EntityDataMap[K], K>;
  put: <K extends EntityKind>(kind: K, id: string, patch: Partial<EntityDataMap[K]>) => void;
  appendRevision: (
    sessionId: string,
    revision: SessionRevision,
    editedAfterFinalizeAt: number,
  ) => void;
  resolveConflict: (id: string, field: string, hlc: string, resolution: ConflictResolution) => void;
  remove: (kind: EntityKind, id: string) => void;
  hydrate: (list: AnyRecordPayload[]) => void;
  reset: () => void;
}

function cloneData<K extends EntityKind>(kind: K, data: EntityDataMap[K]): EntityDataMap[K] {
  if (kind === 'session') {
    const session = data as SessionData;
    return { ...session, revisions: [...session.revisions] } as EntityDataMap[K];
  }
  if (kind === 'appointment') {
    const appointment = data as AppointmentData;
    const overrides: AppointmentData['overrides'] = {};
    for (const [k, v] of Object.entries(appointment.overrides)) {
      overrides[k] = { ...v };
    }
    return {
      ...appointment,
      series: appointment.series ? { ...appointment.series } : null,
      overrides,
    } as EntityDataMap[K];
  }
  if (kind === 'scale') {
    const scale = data as ScaleResultData;
    return { ...scale, answers: [...scale.answers] } as EntityDataMap[K];
  }
  return { ...data };
}

export const useEntities = create<Entities>((set, get) => ({
  records: new Map(),

  create<K extends EntityKind>(
    kind: K,
    id: string,
    data: EntityDataMap[K],
  ): RecordPayload<EntityDataMap[K], K> {
    if (!vault.isUnlocked()) throw Error('locked');
    const now = Date.now();
    const cloned = cloneData(kind, data);
    const fields: Record<string, string> = {};
    for (const key of Object.keys(cloned)) {
      fields[key] = vault.hlc.tick();
    }
    const record = {
      kind,
      id,
      data: cloned,
      fields,
      deletedHlc: null,
      conflicts: [],
      createdAt: now,
      updatedAt: now,
    } as RecordPayload<EntityDataMap[K], K>;
    saveQueue.schedule(record as AnyRecordPayload);
    const records = new Map(get().records);
    records.set(id, record as AnyRecordPayload);
    set({ records });
    return record;
  },

  put<K extends EntityKind>(kind: K, id: string, patch: Partial<EntityDataMap[K]>) {
    if (!vault.isUnlocked()) throw Error('locked');
    const prev = get().records.get(id);
    if (prev && prev.kind !== kind) {
      throw Error(`Record kind mismatch for ${id}: expected ${kind}, found ${prev.kind}`);
    }
    const now = Date.now();
    const patchObj = patch as Record<string, unknown>;
    if (!prev) {
      if (kind !== 'profile') {
        throw Error(`Cannot update missing ${kind} record: ${id}`);
      }
      const data: ProfileData = { ...PROFILE_DEFAULTS };
      const dataObj = data as Record<string, unknown>;
      const fields: Record<string, string> = {};
      for (const [key, value] of Object.entries(patchObj)) {
        if (value === undefined) continue;
        dataObj[key] = value;
        fields[key] = vault.hlc.tick();
      }
      const record: ProfileRecord = {
        kind: 'profile',
        id,
        data,
        fields,
        deletedHlc: null,
        conflicts: [],
        createdAt: now,
        updatedAt: now,
      };
      saveQueue.schedule(record);
      const records = new Map(get().records);
      records.set(id, record);
      set({ records });
      return;
    }

    const prevData = prev.data as Record<string, unknown>;
    const nextData: Record<string, unknown> = { ...prevData };
    const fields = { ...prev.fields };
    for (const [key, value] of Object.entries(patchObj)) {
      if (value === undefined) continue;
      if (prevData[key] !== value) fields[key] = vault.hlc.tick();
      nextData[key] = value;
    }
    const record = {
      ...prev,
      data: nextData,
      fields,
      deletedHlc: null,
      updatedAt: now,
    } as AnyRecordPayload;
    saveQueue.schedule(record);
    const records = new Map(get().records);
    records.set(id, record);
    set({ records });
  },

  appendRevision(sessionId: string, revision: SessionRevision, editedAfterFinalizeAt: number) {
    if (!vault.isUnlocked()) throw Error('locked');
    const prev = get().records.get(sessionId);
    if (!prev || prev.kind !== 'session') {
      throw Error(`Session record not found: ${sessionId}`);
    }
    const exists = prev.data.revisions.some((entry) => entry.id === revision.id);
    if (exists && prev.data.editedAfterFinalizeAt === editedAfterFinalizeAt) return;
    const revisions = exists ? prev.data.revisions : [...prev.data.revisions, { ...revision }];
    const now = Date.now();
    const fields = {
      ...prev.fields,
      revisions: vault.hlc.tick(),
      editedAfterFinalizeAt: vault.hlc.tick(),
    };
    const record: SessionRecord = {
      ...prev,
      data: {
        ...prev.data,
        revisions,
        editedAfterFinalizeAt,
      },
      fields,
      updatedAt: now,
    };
    saveQueue.schedule(record);
    const records = new Map(get().records);
    records.set(sessionId, record);
    set({ records });
  },

  resolveConflict(id: string, field: string, hlc: string, resolution: ConflictResolution) {
    if (!vault.isUnlocked()) throw Error('locked');
    const prev = get().records.get(id);
    if (!prev || prev.deletedHlc) return;
    const idx = prev.conflicts.findIndex((entry) => entry.field === field && entry.hlc === hlc);
    const conflict = idx === -1 ? undefined : prev.conflicts[idx];
    if (!conflict) return;
    const texts = conflictTexts(prev, conflict);
    if (!texts || (resolution === 'append_both' && texts.combined === undefined)) return;
    const conflicts = prev.conflicts.filter((_, i) => i !== idx);
    const data: Record<string, unknown> = { ...prev.data };
    const fields = { ...prev.fields, [field]: vault.hlc.tick() };
    const now = Date.now();
    if (resolution !== 'keep_current') {
      data[field] = resolution === 'take_conflict' ? texts.parallel : texts.combined;
      if (prev.kind === 'session' && prev.data.status === 'finalizata') {
        data.editedAfterFinalizeAt = now;
        fields.editedAfterFinalizeAt = vault.hlc.tick();
      }
    }
    const record = {
      ...prev,
      data,
      fields,
      conflicts,
      updatedAt: now,
    } as AnyRecordPayload;
    saveQueue.schedule(record);
    const records = new Map(get().records);
    records.set(id, record);
    set({ records });
  },

  remove(kind: EntityKind, id: string) {
    if (!vault.isUnlocked()) throw Error('locked');
    const prev = get().records.get(id);
    if (prev && prev.kind !== kind) {
      throw Error(`Record kind mismatch for ${id}: expected ${kind}, found ${prev.kind}`);
    }
    const now = Date.now();
    let record: AnyRecordPayload;
    if (prev) {
      record = {
        ...prev,
        deletedHlc: vault.hlc.tick(),
        updatedAt: now,
      };
    } else if (kind === 'profile') {
      record = {
        kind: 'profile',
        id,
        data: { ...PROFILE_DEFAULTS },
        fields: {},
        deletedHlc: vault.hlc.tick(),
        conflicts: [],
        createdAt: now,
        updatedAt: now,
      };
    } else {
      return;
    }
    saveQueue.schedule(record);
    const records = new Map(get().records);
    records.delete(id);
    set({ records });
  },

  hydrate(list) {
    if (!vault.isUnlocked()) return;
    const records = new Map<string, AnyRecordPayload>();
    for (const row of list) {
      for (const stamp of Object.values(row.fields)) vault.hlc.observe(stamp);
      for (const conflict of row.conflicts) vault.hlc.observe(conflict.hlc);
      if (row.kind === 'appointment') {
        for (const override of Object.values(row.data.overrides)) {
          vault.hlc.observe(override.hlc);
        }
      }
      if (row.deletedHlc) vault.hlc.observe(row.deletedHlc);
      else records.set(row.id, row);
    }
    set({ records });
  },

  reset: () => set({ records: new Map() }),
}));

export const selectProfile = (state: EntitiesState): ProfileData => {
  const record = state.records.get(PROFILE_ID);
  return record?.kind === 'profile' ? record.data : PROFILE_DEFAULTS;
};

/** Every receipt ever issued, the cancelled ones too, by number. */
export const selectReceipts = (state: EntitiesState): ReceiptRecord[] => {
  const out: ReceiptRecord[] = [];
  for (const record of state.records.values()) {
    if (record.kind === 'receipt') out.push(record);
  }
  return out.sort((a, b) => a.data.number - b.data.number || a.createdAt - b.createdAt);
};

export const selectClients = (state: EntitiesState): ClientRecord[] => {
  const out: ClientRecord[] = [];
  for (const record of state.records.values()) {
    if (record.kind === 'client') out.push(record);
  }
  return out;
};

export const selectClient = (state: EntitiesState, id: string): ClientRecord | undefined => {
  const record = state.records.get(id);
  return record?.kind === 'client' ? record : undefined;
};

export const selectSessionsForClient = (
  state: EntitiesState,
  clientId: string,
): SessionRecord[] => {
  const out: SessionRecord[] = [];
  for (const record of state.records.values()) {
    if (record.kind === 'session' && record.data.clientId === clientId) out.push(record);
  }
  out.sort((a, b) => b.data.sessionNo - a.data.sessionNo || b.createdAt - a.createdAt);
  return out;
};

export const selectAllSessions = (state: EntitiesState): SessionRecord[] => {
  const out: SessionRecord[] = [];
  for (const record of state.records.values()) {
    if (record.kind === 'session') out.push(record);
  }
  return out;
};

export const selectSession = (state: EntitiesState, id: string): SessionRecord | undefined => {
  const record = state.records.get(id);
  return record?.kind === 'session' ? record : undefined;
};

export const selectAppointments = (state: EntitiesState): AppointmentRecord[] => {
  const out: AppointmentRecord[] = [];
  for (const record of state.records.values()) {
    if (record.kind === 'appointment' && record.deletedHlc === null) out.push(record);
  }
  return out;
};

export const selectAppointment = (
  state: EntitiesState,
  id: string,
): AppointmentRecord | undefined => {
  const record = state.records.get(id);
  return record?.kind === 'appointment' && record.deletedHlc === null ? record : undefined;
};

export const selectAppointmentsForClient = (
  state: EntitiesState,
  clientId: string,
): AppointmentRecord[] => {
  const out: AppointmentRecord[] = [];
  for (const record of state.records.values()) {
    if (
      record.kind === 'appointment' &&
      record.deletedHlc === null &&
      record.data.clientId === clientId
    ) {
      out.push(record);
    }
  }
  return out;
};

export const selectScales = (state: EntitiesState): ScaleRecord[] => {
  const out: ScaleRecord[] = [];
  for (const record of state.records.values()) {
    if (record.kind === 'scale' && record.deletedHlc === null) out.push(record);
  }
  return out;
};

export const selectScalesForClient = (state: EntitiesState, clientId: string): ScaleRecord[] => {
  const out: ScaleRecord[] = [];
  for (const record of state.records.values()) {
    if (
      record.kind === 'scale' &&
      record.deletedHlc === null &&
      record.data.clientId === clientId
    ) {
      out.push(record);
    }
  }
  out.sort(
    (a, b) =>
      (b.data.date < a.data.date ? -1 : b.data.date > a.data.date ? 1 : 0) ||
      b.createdAt - a.createdAt ||
      (b.id < a.id ? -1 : b.id > a.id ? 1 : 0),
  );
  return out;
};

export const selectDocuments = (state: EntitiesState): DocumentRecord[] => {
  const out: DocumentRecord[] = [];
  for (const record of state.records.values()) {
    if (record.kind === 'document' && record.deletedHlc === null) out.push(record);
  }
  return out;
};

export const selectDocument = (state: EntitiesState, id: string): DocumentRecord | undefined => {
  const record = state.records.get(id);
  return record?.kind === 'document' && record.deletedHlc === null ? record : undefined;
};

export const selectDocumentsForClient = (
  state: EntitiesState,
  clientId: string,
): DocumentRecord[] => {
  const out: DocumentRecord[] = [];
  for (const record of state.records.values()) {
    if (
      record.kind === 'document' &&
      record.deletedHlc === null &&
      record.data.clientId === clientId
    ) {
      out.push(record);
    }
  }
  out.sort((a, b) => b.createdAt - a.createdAt || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0));
  return out;
};

/** The scale whose latest result signals suicide or self-harm, the most recent one first. */
export const clientRiskScale = (state: EntitiesState, clientId: string): ScaleKind | null => {
  const seen = new Set<ScaleKind>();
  for (const { data } of selectScalesForClient(state, clientId)) {
    if (seen.has(data.scale)) continue;
    seen.add(data.scale);
    if (hasRiskSignal(data)) return data.scale;
  }
  return null;
};

export const selectTodayAppointmentClientCount = (
  state: EntitiesState,
  todayIso: string,
): number => {
  const activeClientIds = new Set(
    selectClients(state)
      .filter((c) => c.deletedHlc === null)
      .map((c) => c.id),
  );
  const clientIds = new Set<string>();
  for (const appt of selectAppointments(state)) {
    if (!activeClientIds.has(appt.data.clientId)) continue;
    const occurrences = expandAppointmentOccurrences(appt.id, appt.data, todayIso, todayIso);
    for (const occ of occurrences) {
      if (occ.status !== 'anulata') {
        clientIds.add(occ.clientId);
      }
    }
  }
  return clientIds.size;
};

export const isClientCodeTaken = (
  state: EntitiesState,
  code: string,
  excludeId?: string,
): boolean => {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return false;
  for (const record of state.records.values()) {
    if (
      record.kind === 'client' &&
      record.id !== excludeId &&
      record.data.status !== 'incheiat' &&
      record.data.code.trim().toUpperCase() === normalized
    ) {
      return true;
    }
  }
  return false;
};

export async function loadAll() {
  const epoch = vault.epoch;
  const list: Payload[] = [];
  for (const row of await localDb.records.toArray()) {
    if (row.env && !row.deleted) list.push(await vault.decrypt(row.id, row.env));
  }
  if (vault.epoch === epoch)
    useEntities
      .getState()
      .hydrate([...list.filter((row) => !saveQueue.has(row.id)), ...saveQueue.entries()]);
}
