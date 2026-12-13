import { create } from 'zustand';
import { localDb } from './db';
import { vault } from './vault';
import type { Payload } from './entities';
import { t } from '../text/ro';

const pending = new Map<string, Payload>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let running: Promise<void> | undefined;
let kick = () => {};
export const setSyncKick = (fn: () => void) => {
  kick = fn;
};
export const useSaveStatus = create<{ state: 'ok' | 'error'; message?: string; pending: number }>(
  () => ({ state: 'ok', pending: 0 }),
);
function schedule(item: Payload, delay = 400) {
  clearTimeout(timers.get(item.id));
  pending.set(item.id, item);
  timers.set(
    item.id,
    setTimeout(() => {
      void flush(item.id);
    }, delay),
  );
  useSaveStatus.setState({ pending: pending.size });
}
async function write(id: string, item: Payload, epoch: number) {
  const owner = vault.userId;
  const env = await vault.encrypt(id, item);
  await localDb.transaction('rw', localDb.records, localDb.meta, async () => {
    const prev = await localDb.records.get(id);
    const account = await localDb.meta.get('userId');
    if (epoch !== vault.epoch || (account && account.value !== owner)) throw Error('expired');
    await localDb.records.put({
      id,
      seq: prev?.seq ?? 0,
      dirty: 1,
      env,
      deleted: !!item.deletedHlc,
      baseEnv: prev?.dirty ? prev.baseEnv : (prev?.env ?? null),
      baseSeq: prev?.dirty ? prev.baseSeq : (prev?.seq ?? 0),
      baseDeleted: prev?.dirty ? prev.baseDeleted : (prev?.deleted ?? false),
    });
  });
}
function flush(only?: string): Promise<void> {
  const epoch = vault.epoch;
  async function drain() {
    if (epoch !== vault.epoch) return;
    for (const [id, item] of [...pending]) {
      if (only && only !== id) continue;
      if (epoch !== vault.epoch || pending.get(id) !== item) continue;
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
  flush,
  has: (id: string) => pending.has(id),
  clear() {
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
