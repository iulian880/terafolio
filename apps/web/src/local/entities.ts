import { create } from 'zustand';
import {
  PROFILE_DEFAULTS,
  PROFILE_ID,
  type RecordPayload,
  type ProfileData,
  type EntityKind,
} from '@dc/shared';
import { localDb } from './db';
import { vault } from './vault';
import { saveQueue } from './save-queue';

export type Payload = RecordPayload<ProfileData>;
interface Entities {
  records: Map<string, Payload>;
  put: (kind: EntityKind, id: string, patch: Partial<ProfileData>) => void;
  remove: (kind: EntityKind, id: string) => void;
  hydrate: (list: Payload[]) => void;
  reset: () => void;
}
export const useEntities = create<Entities>((set, get) => {
  function update(kind: EntityKind, id: string, patch: Partial<ProfileData>, deleted: boolean) {
    if (!vault.isUnlocked()) throw Error('locked');
    const prev = get().records.get(id);
    const now = Date.now();
    const fields = { ...prev?.fields };
    const data = { ...(prev?.data ?? PROFILE_DEFAULTS), ...patch };
    for (const key of Object.keys(patch) as (keyof ProfileData)[]) {
      if (!prev || prev.data[key] !== patch[key]) fields[key] = vault.hlc.tick();
    }
    const record = {
      kind,
      id,
      data,
      fields,
      deletedHlc: deleted ? vault.hlc.tick() : null,
      conflicts: prev?.conflicts ?? [],
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
    };
    saveQueue.schedule(record);
    const records = new Map(get().records);
    if (deleted) records.delete(id);
    else records.set(id, record);
    set({ records });
  }
  return {
    records: new Map(),
    put: (kind, id, patch) => update(kind, id, patch, false),
    remove: (kind, id) => update(kind, id, {}, true),
    hydrate(list) {
      if (!vault.isUnlocked()) return;
      const records = new Map<string, Payload>();
      for (const row of list) {
        for (const stamp of Object.values(row.fields)) vault.hlc.observe(stamp);
        if (row.deletedHlc) vault.hlc.observe(row.deletedHlc);
        else records.set(row.id, row);
      }
      set({ records });
    },
    reset: () => set({ records: new Map() }),
  };
});
export const selectProfile = (state: Entities) =>
  state.records.get(PROFILE_ID)?.data ?? PROFILE_DEFAULTS;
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
