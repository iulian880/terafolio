import {
  CounterEnsureResponse,
  CounterNextResponse,
  CounterReleaseResponse,
  formatClientLabel,
  formatDossierNumber,
  uuid7,
  type ClientData,
  type CounterName,
  type EntityDataMap,
  type SessionData,
} from '@terafolio/shared';
import { api, isUnreachable, NetworkError } from '../api/client';
import {
  isClientCodeTaken,
  selectAllSessions,
  selectAppointmentsForClient,
  selectClient,
  selectClients,
  selectDocumentsForClient,
  selectProfile,
  selectScalesForClient,
  selectSession,
  selectSessionsForClient,
  useEntities,
  type EntitiesState,
  type SessionRecord,
} from './entities';
import { deleteEncryptedBlob } from './blob-store';
import { localDb } from './db';
import { saveQueue } from './save-queue';
import { canDiscardDraft } from './session-draft';
import { vault } from './vault';

type PostClient = Pick<typeof api, 'post'>;

export interface ReconcileAdapter {
  isActive?: () => boolean;
  getState?: () => EntitiesState;
  put?: <K extends 'client' | 'session'>(
    kind: K,
    id: string,
    patch: Partial<EntityDataMap[K]>,
  ) => void;
  flush?: () => Promise<void>;
  skipOnlineCheck?: boolean;
  throwOnNetworkError?: boolean;
}

const BUCHAREST_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Bucharest',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function todayIsoDate(now: Date = new Date()): string {
  return BUCHAREST_DATE_FORMAT.format(now);
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function userHeaders(headers?: Record<string, string>): Record<string, string> | undefined {
  if (headers) return headers;
  return vault.userId ? { 'X-Terafolio-User': vault.userId } : undefined;
}

function byCreatedAsc(
  a: { createdAt: number; id: string },
  b: { createdAt: number; id: string },
): number {
  return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function maxNumber(values: number[]): number {
  let max = 0;
  for (const value of values) {
    if (value > max) max = value;
  }
  return max;
}

/** Official numbers only: a provisional one is still to be replaced. */
function heldDossierNumbers(state: EntitiesState): number[] {
  return selectClients(state)
    .filter((c) => !c.data.numberProvisional)
    .map((c) => c.data.number);
}

function heldProtocolNumbers(state: EntitiesState): number[] {
  return selectAllSessions(state)
    .filter((s) => !s.data.protocolProvisional)
    .map((s) => s.data.protocolNo);
}

/**
 * Asks the server for the next official number. A server restored from a backup counts again
 * from that day: when it offers a number this device already holds, its counter is first moved
 * past all of them.
 */
export async function nextNumber(
  name: CounterName,
  held: () => number[],
  apiClient: PostClient,
  headers?: Record<string, string>,
): Promise<CounterNextResponse> {
  const next = () => apiClient.post(`/counters/${name}/next`, {}, CounterNextResponse, headers);
  const given = await next();
  const numbers = held();
  if (!numbers.includes(given.value)) return given;
  await apiClient.post(
    `/counters/${name}/ensure`,
    { atLeast: maxNumber(numbers) },
    CounterEnsureResponse,
    headers,
  );
  return next();
}

export class DuplicateClientCodeError extends Error {}

export async function createClientRecord(
  input: Omit<ClientData, 'number' | 'numberProvisional'>,
  apiClient: PostClient = api,
): Promise<string> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  const headers = userHeaders();

  let number: number | null = null;
  let numberProvisional = true;

  if (isOnline()) {
    try {
      const held = () => heldDossierNumbers(useEntities.getState());
      const res = await nextNumber('client', held, apiClient, headers);
      number = res.value;
      numberProvisional = false;
    } catch (err) {
      if (!isUnreachable(err)) throw err;
    }
  }

  if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');

  // Sync may have added a matching client while the counter request was pending.
  const state = useEntities.getState();
  const code = input.code.trim().toUpperCase();
  if (isClientCodeTaken(state, code)) throw new DuplicateClientCodeError();

  if (number === null) {
    const existing = selectClients(state).map((c) => c.data.number);
    number = maxNumber(existing) + 1;
    numberProvisional = true;
  }

  const id = uuid7();
  state.create('client', id, {
    ...input,
    code,
    number,
    numberProvisional,
  });
  return id;
}

export async function createSessionRecord(
  clientId: string,
  opts?: {
    date?: string;
    appointmentId?: string | null;
    durationMin?: number;
    isActive?: () => boolean;
  },
  apiClient: PostClient = api,
): Promise<string> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  const headers = userHeaders();

  if (!selectClient(useEntities.getState(), clientId)) {
    throw Error(`Client not found: ${clientId}`);
  }

  let protocolNo: number | null = null;
  let allocationId: string | undefined;
  let protocolProvisional = true;

  if (isOnline()) {
    try {
      const held = () => heldProtocolNumbers(useEntities.getState());
      const res = await nextNumber('protocol', held, apiClient, headers);
      protocolNo = res.value;
      allocationId = res.allocationId;
      protocolProvisional = false;
    } catch (err) {
      if (!isUnreachable(err)) throw err;
    }
  }

  if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');

  if (opts?.isActive && !opts.isActive()) throw Error('expired');
  const state = useEntities.getState();
  const client = selectClient(state, clientId);
  if (!client) {
    throw Error(`Client not found: ${clientId}`);
  }
  const profile = selectProfile(state);

  if (protocolNo === null) {
    const existingProtocols = selectAllSessions(state).map((s) => s.data.protocolNo);
    protocolNo = maxNumber(existingProtocols) + 1;
    protocolProvisional = true;
  }

  const sessionNo =
    maxNumber(selectSessionsForClient(state, clientId).map((s) => s.data.sessionNo)) + 1;
  const clientLabel = formatClientLabel(client.data.number, client.data.code);

  const id = uuid7();
  useEntities.getState().create('session', id, {
    clientId,
    protocolNo,
    ...(allocationId ? { allocationId } : {}),
    protocolProvisional,
    sessionNo,
    date: opts?.date ?? todayIsoDate(),
    durationMin: opts?.durationMin ?? profile.defaultDurationMin,
    therapistName: profile.therapistName,
    clientLabel,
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
    paymentAmount: client.data.fee,
    appointmentId: opts?.appointmentId ?? null,
  });
  return id;
}

export async function deleteClientCascade(clientId: string): Promise<'pending' | 'deleted'> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  const state = useEntities.getState();
  const sessions = selectSessionsForClient(state, clientId);
  const appointments = selectAppointmentsForClient(state, clientId);
  const scales = selectScalesForClient(state, clientId);
  const documents = selectDocumentsForClient(state, clientId);
  for (const session of sessions) {
    useEntities.getState().remove('session', session.id);
  }
  for (const appointment of appointments) {
    useEntities.getState().remove('appointment', appointment.id);
  }
  for (const scale of scales) {
    useEntities.getState().remove('scale', scale.id);
  }
  for (const doc of documents) {
    useEntities.getState().remove('document', doc.id);
  }
  useEntities.getState().remove('client', clientId);
  await saveQueue.flush();
  if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');
  for (const doc of documents) {
    try {
      await deleteEncryptedBlob(doc.data.blobId);
    } catch {
      // Best-effort remote blob cleanup; local cache row was already removed.
    }
    if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');
  }
  // A failed write stays queued for retry even when flush resolves.
  return saveQueue.has(clientId) ||
    sessions.some((session) => saveQueue.has(session.id)) ||
    appointments.some((appointment) => saveQueue.has(appointment.id)) ||
    scales.some((scale) => saveQueue.has(scale.id)) ||
    documents.some((doc) => saveQueue.has(doc.id))
    ? 'pending'
    : 'deleted';
}

export async function closeOrDiscardSession(
  sessionId: string,
  apiClient: PostClient = api,
): Promise<'discarded' | 'saved'> {
  const epoch = vault.epoch;
  const session = selectSession(useEntities.getState(), sessionId);
  if (!session) return 'saved';

  if (
    canDiscardDraft(
      session,
      selectClient(useEntities.getState(), session.data.clientId)?.data.fee,
    ) &&
    !selectScalesForClient(useEntities.getState(), session.data.clientId).some(
      (scale) => scale.data.sessionId === sessionId,
    )
  ) {
    const headers = userHeaders();
    useEntities.getState().remove('session', sessionId);
    await saveQueue.flush();
    if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');
    if (saveQueue.has(sessionId)) throw Error('pending');
    if (selectSession(useEntities.getState(), sessionId)) return 'saved';

    const { allocationId } = session.data;
    if (!session.data.protocolProvisional && allocationId && isOnline()) {
      // A concurrent edit may win during sync. Only return a number once
      // the tombstone has been acknowledged and is still the local state.
      await saveQueue.syncNow();
      const row = await localDb.records.get(sessionId);
      if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');
      if (saveQueue.has(sessionId)) throw Error('pending');
      if (!row?.deleted || selectSession(useEntities.getState(), sessionId)) return 'saved';
      if (row.dirty || !row.seq) return 'discarded';
      try {
        await apiClient.post(
          '/counters/protocol/release',
          { value: session.data.protocolNo, allocationId },
          CounterReleaseResponse,
          headers,
        );
      } catch (err) {
        if (!isUnreachable(err)) throw err;
      }
    }
    return 'discarded';
  }

  await saveQueue.flush();
  if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');
  if (saveQueue.has(sessionId)) throw Error('pending');
  return 'saved';
}

export async function reconcileProvisionals(
  apiClient: PostClient = api,
  headers?: Record<string, string>,
  adapter?: ReconcileAdapter,
): Promise<boolean> {
  const startEpoch = vault.epoch;
  const isActive = adapter?.isActive ?? (() => vault.isUnlocked() && vault.epoch === startEpoch);
  if (!isActive()) return false;

  const getState = adapter?.getState ?? (() => useEntities.getState());
  const put: NonNullable<ReconcileAdapter['put']> =
    adapter?.put ?? ((kind, id, patch) => useEntities.getState().put(kind, id, patch));
  const flush = adapter?.flush ?? (() => saveQueue.flush());
  const skipOnlineCheck = adapter?.skipOnlineCheck ?? false;
  const throwOnNetworkError = adapter?.throwOnNetworkError ?? false;
  const reqHeaders = userHeaders(headers);

  let changed = false;
  let dirty = false;

  try {
    if (skipOnlineCheck || isOnline()) {
      const provisionalClients = selectClients(getState())
        .filter((c) => c.data.numberProvisional)
        .sort(byCreatedAsc);

      for (const client of provisionalClients) {
        if (!isActive()) return changed;
        const { value: officialNo } = await nextNumber(
          'client',
          () => heldDossierNumbers(getState()),
          apiClient,
          reqHeaders,
        );
        if (!isActive()) return changed;
        const current = selectClient(getState(), client.id);
        if (!current || !current.data.numberProvisional) continue;

        const oldPrefix = `${formatDossierNumber(current.data.number)} · `;
        const newPrefix = `${formatDossierNumber(officialNo)} · `;
        put('client', current.id, { number: officialNo, numberProvisional: false });
        changed = true;
        dirty = true;

        if (oldPrefix !== newPrefix) {
          for (const session of selectSessionsForClient(getState(), current.id)) {
            if (session.data.clientLabel.startsWith(oldPrefix)) {
              const nextLabel = `${newPrefix}${session.data.clientLabel.slice(oldPrefix.length)}`;
              put('session', session.id, { clientLabel: nextLabel.slice(0, 32) });
            }
          }
        }
      }

      const provisionalSessions = selectAllSessions(getState())
        .filter((s) => s.data.protocolProvisional)
        .sort(byCreatedAsc);

      for (const session of provisionalSessions) {
        if (!isActive()) return changed;
        const { value: officialProto, allocationId } = await nextNumber(
          'protocol',
          () => heldProtocolNumbers(getState()),
          apiClient,
          reqHeaders,
        );
        if (!isActive()) return changed;
        const current = selectSession(getState(), session.id);
        if (!current || !current.data.protocolProvisional) continue;

        put('session', current.id, {
          protocolNo: officialProto,
          protocolProvisional: false,
          allocationId,
        });
        changed = true;
        dirty = true;
      }
    }
  } catch (err) {
    if (dirty && isActive()) {
      await flush();
      dirty = false;
    }
    if (!(err instanceof NetworkError) || throwOnNetworkError) {
      throw err;
    }
  }

  if (isActive()) {
    const byClient = new Map<string, SessionRecord[]>();
    for (const session of selectAllSessions(getState())) {
      const list = byClient.get(session.data.clientId);
      if (list) list.push(session);
      else byClient.set(session.data.clientId, [session]);
    }

    for (const sessions of byClient.values()) {
      if (sessions.length < 2) continue;
      const seen = new Set<number>();
      let hasDuplicate = false;
      let maxNo = 0;
      for (const session of sessions) {
        const no = session.data.sessionNo;
        if (no > maxNo) maxNo = no;
        if (seen.has(no)) hasDuplicate = true;
        seen.add(no);
      }
      if (!hasDuplicate) continue;

      const used = new Set<number>();
      const drafts: SessionRecord[] = [];
      for (const session of sessions) {
        if (session.data.status === 'finalizata') used.add(session.data.sessionNo);
        else drafts.push(session);
      }

      drafts.sort(byCreatedAsc);
      for (const draft of drafts) {
        if (!used.has(draft.data.sessionNo)) {
          used.add(draft.data.sessionNo);
          continue;
        }
        const nextNo = ++maxNo;
        used.add(nextNo);
        put('session', draft.id, { sessionNo: nextNo });
        changed = true;
        dirty = true;
      }
    }
  }

  if (dirty && isActive()) {
    await flush();
  }
  return changed;
}

export function canExportProtocol(
  session: SessionData,
  client?: ClientData,
): { ok: true } | { ok: false; reason: 'protocol_provisional' | 'client_provisional' } {
  if (session.protocolProvisional) {
    return { ok: false, reason: 'protocol_provisional' };
  }
  if (client?.numberProvisional) {
    return { ok: false, reason: 'client_provisional' };
  }
  return { ok: true };
}
