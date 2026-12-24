import type {
  AppointmentOverride,
  ConflictEntry,
  EntityKind,
  NoteSnapshot,
  RecordPayload,
  SessionRevision,
} from '@terafolio/shared';
import { mergeNoteHistory } from '../local/note-history';

export function mergeAppointmentOverrides(
  a: Record<string, AppointmentOverride>,
  b: Record<string, AppointmentOverride>,
): Record<string, AppointmentOverride> {
  const out: Record<string, AppointmentOverride> = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    const entryA = a[key];
    const entryB = b[key];
    if (entryA && !entryB) {
      out[key] = { ...entryA };
    } else if (!entryA && entryB) {
      out[key] = { ...entryB };
    } else if (entryA && entryB) {
      // Offline changes to a removed date must not recreate it on reconnect.
      if (entryA.deleted !== entryB.deleted) {
        out[key] = { ...(entryA.deleted ? entryA : entryB) };
        continue;
      }
      const bWins =
        entryB.hlc > entryA.hlc ||
        (entryB.hlc === entryA.hlc && JSON.stringify(entryB) > JSON.stringify(entryA));
      out[key] = { ...(bWins ? entryB : entryA) };
    }
  }
  return out;
}

export function mergeRevisions(
  a: readonly SessionRevision[],
  b: readonly SessionRevision[],
): SessionRevision[] {
  const byId = new Map<string, SessionRevision>();
  for (const rev of a) {
    if (!byId.has(rev.id)) byId.set(rev.id, rev);
  }
  for (const rev of b) {
    if (!byId.has(rev.id)) byId.set(rev.id, rev);
  }
  return [...byId.values()].sort(
    (x, y) => x.savedAt - y.savedAt || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
  );
}

export function conflictKey(entry: ConflictEntry): string {
  return JSON.stringify([entry.field, entry.hlc]);
}

export function merge3<T extends object, K extends EntityKind = EntityKind>(
  base: RecordPayload<T, K> | null,
  local: RecordPayload<T, K>,
  remote: RecordPayload<T, K>,
  longText: readonly string[],
  now: number,
): RecordPayload<T, K> {
  const data = { ...local.data };
  const fields = { ...local.fields };
  const conflicts = new Map<string, ConflictEntry>();
  const baseConflictKeys = new Set((base?.conflicts ?? []).map(conflictKey));
  const localConflictKeys = new Set(local.conflicts.map(conflictKey));
  const remoteConflictKeys = new Set(remote.conflicts.map(conflictKey));

  function remember(entry: ConflictEntry) {
    const key = conflictKey(entry);
    if (!conflicts.has(key)) conflicts.set(key, entry);
  }

  for (const entry of [...local.conflicts, ...remote.conflicts]) {
    const key = conflictKey(entry);
    // If a conflict existed in base and was removed on either side, it was explicitly resolved.
    if (
      baseConflictKeys.has(key) &&
      (!localConflictKeys.has(key) || !remoteConflictKeys.has(key))
    ) {
      continue;
    }
    remember(entry);
  }

  for (const [name, stamp] of Object.entries(remote.fields)) {
    if (stamp > (fields[name] ?? '')) fields[name] = stamp;
  }

  const names = new Set([...Object.keys(local.data), ...Object.keys(remote.data)]);
  for (const name of names) {
    const key = name as keyof T;
    const a = local.data[key],
      b = remote.data[key];

    if (local.kind === 'client' && name === 'noteHistory' && Array.isArray(a) && Array.isArray(b)) {
      data[key] = mergeNoteHistory(a as NoteSnapshot[], b as NoteSnapshot[]) as T[keyof T];
      continue;
    }

    if (local.kind === 'session' && name === 'revisions' && Array.isArray(a) && Array.isArray(b)) {
      data[key] = mergeRevisions(a as SessionRevision[], b as SessionRevision[]) as T[keyof T];
      continue;
    }

    if (
      local.kind === 'appointment' &&
      name === 'overrides' &&
      a &&
      typeof a === 'object' &&
      !Array.isArray(a) &&
      b &&
      typeof b === 'object' &&
      !Array.isArray(b)
    ) {
      data[key] = mergeAppointmentOverrides(
        a as Record<string, AppointmentOverride>,
        b as Record<string, AppointmentOverride>,
      ) as T[keyof T];
      continue;
    }

    if (
      local.kind === 'session' &&
      name === 'editedAfterFinalizeAt' &&
      (typeof a === 'number' || a === null) &&
      (typeof b === 'number' || b === null)
    ) {
      if (typeof a === 'number' && typeof b === 'number') data[key] = Math.max(a, b) as T[keyof T];
      else data[key] = (a ?? b) as T[keyof T];
      continue;
    }

    if (a === b) continue;
    if (base && a === base.data[key]) data[key] = b;
    else if (!base || b !== base.data[key]) {
      const l = local.fields[name] ?? '',
        r = remote.fields[name] ?? '';
      // Two tabs may tick the same device clock simultaneously.
      const remoteWins = r > l || (r === l && JSON.stringify(b) > JSON.stringify(a));
      if (remoteWins) data[key] = b;
      if (longText.includes(name)) {
        remember({
          field: name,
          value: remoteWins ? a : b,
          hlc: remoteWins ? l : r,
          detectedAt: now,
        });
      }
    }
  }

  const [deletion, other] =
    (local.deletedHlc ?? '') >= (remote.deletedHlc ?? '')
      ? [local.deletedHlc, remote]
      : [remote.deletedHlc, local];
  const deletedHlc =
    deletion &&
    Object.entries(other.fields).every(
      ([name, stamp]) => stamp === base?.fields[name] || stamp < deletion,
    )
      ? deletion
      : null;
  return {
    ...local,
    data,
    fields,
    conflicts: [...conflicts.values()],
    deletedHlc,
    createdAt: Math.min(local.createdAt, remote.createdAt),
    updatedAt: Math.max(local.updatedAt, remote.updatedAt),
  };
}
