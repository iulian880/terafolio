import type { RecordPayload, ConflictEntry } from '@dc/shared';

export function merge3<T extends object>(
  base: RecordPayload<T> | null,
  local: RecordPayload<T>,
  remote: RecordPayload<T>,
  longText: readonly string[],
  now: number,
): RecordPayload<T> {
  const data = { ...local.data };
  const fields = { ...local.fields };
  const conflicts = new Map<string, ConflictEntry>();
  function remember(entry: ConflictEntry) {
    const key = JSON.stringify([entry.field, entry.hlc]);
    if (!conflicts.has(key)) conflicts.set(key, entry);
  }
  for (const entry of [...local.conflicts, ...remote.conflicts]) remember(entry);
  for (const [name, stamp] of Object.entries(remote.fields)) {
    if (stamp > (fields[name] ?? '')) fields[name] = stamp;
  }

  const names = new Set([...Object.keys(local.data), ...Object.keys(remote.data)]);
  for (const name of names) {
    const key = name as keyof T;
    const a = local.data[key],
      b = remote.data[key];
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
