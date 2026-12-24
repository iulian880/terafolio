import { create } from 'zustand';
import { localDb } from './db';
import { vault } from './vault';
import type { ConflictEntry, Envelope } from '@terafolio/shared';
import { canDiscardDraft } from './session-draft';
import { useEntities } from './entities';
import type { Payload, SessionRecord } from './entities';
import { conflictKey, mergeAppointmentOverrides, mergeRevisions } from '../sync/merge';
import { t } from '../text/ro';
import { mergeNoteHistory } from './note-history';

const retry = new Map<string, { owner: string; deviceId: string; env: Envelope }>();
const pending = new Map<string, Payload>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
// The UI can undo an appointment deletion only until its first write. Keep it
// pending so sync cannot refresh over it. Forced saves still drain immediately.
const appointmentUndos = new Map<string, () => void>();
function finishAppointmentUndo(id: string) {
  const finish = appointmentUndos.get(id);
  appointmentUndos.delete(id);
  finish?.();
}
function deferAppointmentDeletion(id: string, durationMs: number, onFinish: () => void) {
  finishAppointmentUndo(id);
  if (pending.get(id)?.kind !== 'appointment') {
    onFinish();
    return () => false;
  }
  appointmentUndos.set(id, onFinish);
  clearTimeout(timers.get(id));
  timers.set(
    id,
    setTimeout(() => void flush(id), durationMs),
  );
  return () => {
    if (appointmentUndos.get(id) !== onFinish) return false;
    finishAppointmentUndo(id);
    return true;
  };
}
let running: Promise<void> | undefined;
let kick = () => {};
let syncNow: (() => Promise<void>) | undefined;
export const setSyncKick = (fn: () => void, sync?: () => Promise<void>) => {
  syncNow = sync;
  kick = fn;
};
export const useSaveStatus = create<{ state: 'ok' | 'error'; message?: string; pending: number }>(
  () => ({ state: 'ok', pending: 0 }),
);
function schedule(item: Payload, delay = 400) {
  pending.set(item.id, item);
  // Edits to another date of this series share the same bounded deadline.
  if (appointmentUndos.has(item.id)) return;
  clearTimeout(timers.get(item.id));
  timers.set(
    item.id,
    setTimeout(() => {
      void flush(item.id);
    }, delay),
  );
  useSaveStatus.setState({ pending: pending.size });
}
function rebaseLocal(item: Payload, other: Payload): Payload {
  if (other.kind !== item.kind) return item;
  const data: Record<string, unknown> = { ...(item.data as Record<string, unknown>) };
  const otherData = other.data as Record<string, unknown>;
  const fields = { ...item.fields };
  for (const field of Object.keys(other.fields)) {
    const stamp = other.fields[field] ?? '';
    vault.hlc.observe(stamp);
    if (item.kind === 'session' && (field === 'revisions' || field === 'editedAfterFinalizeAt')) {
      if (stamp > (fields[field] ?? '')) fields[field] = stamp;
      continue;
    }
    if (item.kind === 'appointment' && field === 'overrides') {
      if (stamp > (fields[field] ?? '')) fields[field] = stamp;
      continue;
    }
    if (stamp > (fields[field] ?? '')) {
      data[field] = otherData[field];
      fields[field] = stamp;
    }
  }
  if (
    item.kind === 'client' &&
    other.kind === 'client' &&
    item.data.noteHistory &&
    other.data.noteHistory
  ) {
    data.noteHistory = mergeNoteHistory(item.data.noteHistory, other.data.noteHistory);
  }
  if (item.kind === 'session' && other.kind === 'session') {
    data.revisions = mergeRevisions(item.data.revisions, other.data.revisions);
    const a = item.data.editedAfterFinalizeAt;
    const b = other.data.editedAfterFinalizeAt;
    data.editedAfterFinalizeAt = a !== null && b !== null ? Math.max(a, b) : (a ?? b);
  }
  if (item.kind === 'appointment' && other.kind === 'appointment') {
    for (const entry of Object.values(other.data.overrides)) {
      vault.hlc.observe(entry.hlc);
    }
    data.overrides = mergeAppointmentOverrides(item.data.overrides, other.data.overrides);
  }
  const itemConflictKeys = new Set(item.conflicts.map(conflictKey));
  const otherConflictKeys = new Set(other.conflicts.map(conflictKey));
  const reconciledConflicts = new Map<string, ConflictEntry>();

  for (const entry of other.conflicts) {
    if (entry.hlc) vault.hlc.observe(entry.hlc);
  }

  for (const entry of item.conflicts) {
    const key = conflictKey(entry);
    const resolvedInOther =
      !otherConflictKeys.has(key) &&
      (other.fields[entry.field] ?? '') > (item.fields[entry.field] ?? '');
    if (!resolvedInOther && !reconciledConflicts.has(key)) {
      reconciledConflicts.set(key, entry);
    }
  }

  for (const entry of other.conflicts) {
    const key = conflictKey(entry);
    const resolvedInItem =
      !itemConflictKeys.has(key) &&
      (item.fields[entry.field] ?? '') > (other.fields[entry.field] ?? '');
    if (!resolvedInItem && !reconciledConflicts.has(key)) {
      reconciledConflicts.set(key, entry);
    }
  }

  return {
    ...item,
    data,
    fields,
    conflicts: [...reconciledConflicts.values()],
    createdAt: Math.min(item.createdAt, other.createdAt),
    updatedAt: Math.max(item.updatedAt, other.updatedAt),
  } as Payload;
}

// The previous allocation may already belong to another session.
export function provisionalAfterDeletion(record: SessionRecord, stamp: string): SessionRecord {
  const data = { ...record.data, protocolProvisional: true };
  delete data.allocationId;
  return {
    ...record,
    data,
    fields: { ...record.fields, protocolProvisional: stamp, allocationId: stamp },
  };
}

async function write(id: string, item: Payload, epoch: number) {
  const owner = vault.userId;
  if (!owner) throw Error('locked');
  // Keep the last encrypted snapshot until IndexedDB confirms its transaction.
  const snapshot = await vault.encrypt(id, item);
  if (epoch !== vault.epoch) throw Error('expired');
  retry.set(id, { owner, deviceId: vault.deviceId, env: snapshot });
  for (let n = 0; n < 5; n++) {
    const source = await localDb.records.get(id);
    let merged = item;
    if (source?.env) {
      const other = await vault.decrypt(id, source.env, true);
      merged = rebaseLocal(item, other);
      // Another tab may already have saved work on this apparently empty draft.
      if (
        item.kind === 'session' &&
        item.deletedHlc &&
        canDiscardDraft(item, item.data.paymentAmount) &&
        other.kind === 'session' &&
        !other.deletedHlc &&
        merged.kind === 'session' &&
        !canDiscardDraft(merged, item.data.paymentAmount)
      ) {
        merged = { ...merged, deletedHlc: null };
      }
    }
    if (source?.deleted && !merged.deletedHlc && merged.kind === 'session') {
      merged = provisionalAfterDeletion(merged, vault.hlc.tick());
    }
    const env = merged === item ? snapshot : await vault.encrypt(id, merged);
    const saved = await localDb.transaction('rw', localDb.records, localDb.meta, async () => {
      const prev = await localDb.records.get(id);
      const account = await localDb.meta.get('userId');
      if (
        epoch !== vault.epoch ||
        account?.value !== owner ||
        (await localDb.meta.get('deviceId'))?.value !== vault.deviceId
      ) {
        if (retry.get(id)?.env === snapshot) retry.delete(id);
        throw Error('expired');
      }
      if (prev?.seq !== source?.seq || prev?.env?.iv !== source?.env?.iv) return false;
      await localDb.records.put({
        id,
        seq: prev?.seq ?? 0,
        dirty: 1,
        env,
        deleted: !!merged.deletedHlc,
        baseEnv: prev?.dirty ? prev.baseEnv : (prev?.env ?? null),
        baseSeq: prev?.dirty ? prev.baseSeq : (prev?.seq ?? 0),
        baseDeleted: prev?.dirty ? prev.baseDeleted : (prev?.deleted ?? false),
      });
      return true;
    });
    if (!saved) continue;
    if (epoch === vault.epoch) {
      retry.delete(id);
      if (vault.isUnlocked() && pending.get(id) === item && !merged.deletedHlc) {
        useEntities.setState((state) => ({ records: new Map(state.records).set(id, merged) }));
      }
    }
    return;
  }
  throw Error('busy');
}
function flush(only?: string): Promise<void> {
  const epoch = vault.epoch;
  async function drain() {
    if (epoch !== vault.epoch) return;
    for (const [id, item] of [...pending]) {
      if (only && only !== id) continue;
      if (epoch !== vault.epoch || pending.get(id) !== item) continue;
      finishAppointmentUndo(id);
      clearTimeout(timers.get(id));
      try {
        await write(id, item, epoch);
      } catch {
        if (epoch === vault.epoch && pending.get(id) === item) {
          schedule(item, 5000);
          useSaveStatus.setState({ state: 'error', message: t.sync.failedSave });
        }
        continue;
      }
      if (epoch !== vault.epoch) return;
      if (pending.get(id) === item) {
        pending.delete(id);
        timers.delete(id);
      }
      useSaveStatus.setState(
        pending.size ? { pending: pending.size } : { state: 'ok', message: undefined, pending: 0 },
      );
      kick();
    }
  }
  const work = running ? running.then(drain, drain) : drain();
  running = work;
  return work.finally(() => {
    if (work === running) running = undefined;
  });
}
export const saveQueue = {
  schedule,
  deferAppointmentDeletion,
  syncNow: () => syncNow?.(),
  flush,
  entries: () => [...pending.values()],
  has: (id: string) => pending.has(id),
  async resume(owner: string) {
    for (const [id, item] of retry) {
      if (item.owner !== owner || item.deviceId !== vault.deviceId) {
        retry.delete(id);
        continue;
      }
      schedule(await vault.decrypt(id, item.env));
    }
    if (pending.size) await flush();
    else useSaveStatus.setState({ state: 'ok', message: undefined, pending: 0 });
  },
  clear() {
    for (const id of appointmentUndos.keys()) finishAppointmentUndo(id);
    if (pending.size) useSaveStatus.setState({ state: 'error', message: t.sync.failedSave });
    for (const handle of timers.values()) clearTimeout(handle);
    timers.clear();
    pending.clear();
    running = undefined;
    useSaveStatus.setState({ pending: 0 });
  },
};
export function bindSaveEvents(win: EventTarget, doc: Document) {
  const save = () => {
    void flush();
  };
  const hide = () => {
    if (doc.visibilityState === 'hidden') save();
  };
  win.addEventListener('pagehide', save);
  doc.addEventListener('visibilitychange', hide);
  return () => {
    win.removeEventListener('pagehide', save);
    doc.removeEventListener('visibilitychange', hide);
  };
}
if (typeof window !== 'undefined') bindSaveEvents(window, document);
