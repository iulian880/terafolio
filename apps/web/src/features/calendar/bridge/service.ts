import { create } from 'zustand';
import { z } from 'zod';
import { CalendarCommand, CalendarReply, type CalendarAction } from '@terafolio/shared';
import { api, ApiError } from '../../../api/client';
import { vault } from '../../../local/vault';
import { localDb } from '../../../local/db';
import { useEntities } from '../../../local/entities';
import { useSyncStatus } from '../../../sync/status';
import { useSaveStatus } from '../../../local/save-queue';
import {
  syncCalendar,
  applySuggestion,
  type Suggestion,
  type SyncResult,
  type CalendarBridgeOptions,
} from './engine';
import { keyFor, openStorage, type Credential } from './storage';

export const providers = ['google', 'apple'] as const;
export type Provider = (typeof providers)[number];
type Entry = {
  connected: boolean;
  working: boolean;
  syncedAt?: number;
  suspended?: boolean;
  error?: string;
  result?: SyncResult;
};
const blank = (): Entry => ({ connected: false, working: false });
const initial = () => ({ google: blank(), apple: blank() });
export const useBridge = create<Record<Provider, Entry>>(() => initial());
const update = (provider: Provider, changes: Partial<Entry>) =>
  useBridge.setState((s) => ({ ...s, [provider]: { ...s[provider], ...changes } }));
export function problem(error: unknown): string {
  if (error instanceof ApiError && error.status === 429)
    return 'Prea multe cereri. Încearcă din nou peste câteva minute.';
  const code = error instanceof Error ? error.message : '';
  switch (code) {
    case 'auth':
      return 'Accesul a expirat sau a fost refuzat. Deconectează calendarul și conectează-l din nou.';
    case 'foreign-calendar':
      return 'Acest calendar conține ședințe gestionate de alt dispozitiv. Continuă sincronizarea pe dispozitivul inițial pentru a evita dublurile.';
    case 'missing':
      return 'Calendarul Terafolio nu a fost găsit. Verifică dacă mai există în cont.';
    case 'unsupported':
      return 'Conectarea nu este disponibilă în acest browser. Folosește o versiune recentă de Safari, Chrome sau Firefox.';
    case 'disabled':
      return 'Conectarea Google nu este configurată pe server.';
    case 'limit':
      return 'Furnizorul a limitat sincronizarea. Reîncearcă mai târziu.';
    case 'conflict':
    case 'stale':
      return 'Programarea s-a schimbat între timp. Sincronizează din nou.';
    case 'not-ready':
    case 'unsaved':
      return 'Așteaptă să se salveze modificările din Terafolio.';
    case 'invalid':
      return 'Verifică datele de conectare și calendarul selectat.';
    case 'popup':
      return 'Permite deschiderea unei file pentru conectarea la Google.';
    case 'cancel':
      return 'Conectarea la Google a fost anulată sau a expirat.';
    case 'busy':
      return 'Calendarul se sincronizează deja în altă filă.';
    case 'revocation':
      return 'Conexiunea a fost ștearsă de aici. Revocă accesul și din contul Google.';
    default:
      return 'Nu am putut comunica cu serviciul. Verifică internetul și încearcă din nou.';
  }
}
const response = z.union([
  CalendarReply,
  z.object({ kind: z.literal('failure'), reason: z.string() }),
]);
async function send(cmd: CalendarCommand) {
  if (!vault.isUnlocked() || !vault.userId) throw Error('expired');
  const parsed = CalendarCommand.safeParse(cmd);
  if (!parsed.success) throw Error('invalid');
  const controller = new AbortController();
  const off = vault.onLock(() => controller.abort());
  try {
    const res = await api.post(
      '/calendar/sync',
      parsed.data,
      response,
      { 'X-Terafolio-User': vault.userId },
      controller.signal,
    );
    if (controller.signal.aborted) throw Error('expired');
    if (res.kind === 'failure') throw Error(res.reason);
    return res;
  } finally {
    off();
  }
}
function ready() {
  const s = useSyncStatus.getState(),
    w = useSaveStatus.getState();
  return (
    s.state === 'idle' &&
    !!s.lastSyncAt &&
    !s.pending &&
    !s.oversized &&
    w.state === 'ok' &&
    !w.pending &&
    navigator.onLine !== false
  );
}
const interrupted = (e: unknown) =>
  e instanceof Error && (e.message === 'not-ready' || e.message === 'stale');
function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
type Task =
  | { type: 'sync' }
  | { type: 'connect'; command: Extract<CalendarCommand, { op: 'connect' }> }
  | { type: 'disconnect' }
  | { type: 'resolve'; suggestion: Suggestion; choice: 'local' | 'remote' };
export async function runBridge(p: Provider, task: Task = { type: 'sync' }, automatic = false) {
  if (!vault.isUnlocked() || useBridge.getState()[p].working) return;
  const epoch = vault.epoch,
    owner = vault.userId,
    device = vault.deviceId;
  const current = () =>
    vault.isUnlocked() &&
    epoch === vault.epoch &&
    vault.userId === owner &&
    vault.deviceId === device;
  const patch = (data: Partial<Entry>) => {
    if (current()) update(p, data);
  };
  const run = async () => {
    if (!current()) return;
    const storage = await openStorage(p, current);
    let c = await storage.load();
    if (!current()) return;
    if (task.type === 'disconnect') {
      await storage.disconnect(c);
      patch({
        ...blank(),
        suspended: false,
        result: undefined,
        error: undefined,
        syncedAt: undefined,
        working: true,
      });
      if (c?.credential.provider === 'google' && current()) {
        try {
          await send({ ...c.credential, op: 'disconnect' });
        } catch {
          throw Error('revocation');
        }
      }
      return;
    }
    if (task.type === 'connect') {
      if (c || task.command.provider !== p) throw Error('stale');
      const previousCalendar = await storage.previousCalendar();
      const cmd =
        task.command.provider === 'google'
          ? {
              provider: 'google' as const,
              op: 'connect' as const,
              code: task.command.code,
              verifier: task.command.verifier,
              ...(previousCalendar ? { previousCalendar } : {}),
            }
          : task.command;
      await storage.check();
      const r = await send(cmd);
      if (!current()) return;
      if (r.kind !== 'connected') throw Error('invalid');
      const credential: Credential =
        cmd.provider === 'apple'
          ? { provider: 'apple', email: cmd.email, password: cmd.password }
          : { provider: 'google', refreshToken: r.refreshToken ?? '' };
      if (credential.provider === 'google' && !credential.refreshToken) throw Error('auth');
      c = { calendar: r.calendar, credential, links: [], secret: randomId() };
      await storage.connect(c);
    }
    if (!c) {
      patch({
        ...blank(),
        suspended: false,
        working: true,
        result: undefined,
        error: undefined,
        syncedAt: undefined,
      });
      return;
    }
    const connection = c;
    patch({
      connected: true,
      syncedAt: c.syncedAt,
      suspended: !!c.suspended,
      ...(task.type === 'connect' ? { error: undefined, result: undefined } : {}),
    });
    if (c.suspended) {
      patch({ result: undefined, error: problem(Error('auth')) });
      return;
    }
    // Returning from an authorization tab and focusing the main page triggers a
    // vault refresh. Give that refresh a chance to finish before a manual task.
    const settle = async () => {
      for (let i = 0; !automatic && !ready() && i < 16; i++) {
        if (!current()) return;
        const replica = useSyncStatus.getState();
        if (replica.state !== 'syncing' && !replica.pending && !useSaveStatus.getState().pending)
          break;
        await new Promise((resolve) => setTimeout(resolve, 125));
      }
    };
    await settle();
    if (!current()) return;
    if (!ready()) {
      if (automatic || task.type === 'connect') return;
      throw Error('not-ready');
    }
    // Throttle failed attempts as well as successes, across tabs and visibility
    // events. A manual retry or explicit approval remains available immediately.
    if (automatic) {
      const age = Date.now() - Math.max(c.syncedAt ?? 0, c.attemptedAt ?? 0);
      if (document.hidden || (age >= 0 && age < 120000)) return;
    }
    c.attemptedAt = Date.now();
    await storage.persist(c);
    const opts: CalendarBridgeOptions = {
      secret: c.secret,
      links: c.links,
      current,
      request: async (action: CalendarAction) => {
        const state = useEntities.getState().records;
        await storage.check();
        if (!current()) throw Error('expired');
        if (action.op !== 'list' && useEntities.getState().records !== state) throw Error('stale');
        if (!ready() || (automatic && document.hidden)) throw Error('not-ready');
        const reply = await send({
          ...connection.credential,
          op: 'sync',
          calendar: connection.calendar,
          action,
        }).catch(async (e: unknown) => {
          if (current() && e instanceof Error && e.message === 'auth') {
            patch({ suspended: true, result: undefined, error: problem(e) });
            connection.suspended = true;
            await storage.persist(connection);
          }
          throw e;
        });
        if (!current()) throw Error('expired');
        await storage.check();
        return reply;
      },
      checkpoint: async (links) => {
        connection.links = links;
        await storage.persist(connection);
      },
    };
    // A background vault refresh can begin between listing events and making the
    // first change. Re-list after a short quiet period, never replay a write.
    const steady = async <T>(work: () => Promise<T>) => {
      for (let retries = 0; ; retries++) {
        try {
          return await work();
        } catch (e) {
          if (
            !(e instanceof Error && e.message === 'not-ready') ||
            retries >= 2 ||
            !current() ||
            document.hidden
          )
            throw e;
          await new Promise((resolve) => setTimeout(resolve, 450));
          await settle();
          await storage.check();
        }
      }
    };
    if (task.type === 'resolve') {
      const { suggestion, choice } = task;
      await steady(() => applySuggestion({ ...opts, links: connection.links }, suggestion, choice));
      if (!current()) return;
      const result = useBridge.getState()[p].result;
      if (result)
        patch({
          result: {
            ...result,
            links: connection.links,
            conflicts: Math.max(
              0,
              result.conflicts - Number(task.suggestion.conflict || task.suggestion.blocked),
            ),
            suggestions: result.suggestions.filter((v) => v.key !== task.suggestion.key),
          },
        });
      patch({ error: undefined });
      return;
    }
    const result = await steady(() => syncCalendar({ ...opts, links: connection.links })).catch(
      async (e: unknown) => {
        // Yielding to a vault refresh is not a failed attempt: resume as soon as it settles.
        if (automatic && interrupted(e) && current()) {
          c.attemptedAt = undefined;
          await storage.persist(c);
        }
        throw e;
      },
    );
    c.syncedAt = Date.now();
    c.links = result.links;
    await storage.persist(c);
    patch({ syncedAt: c.syncedAt, result, error: undefined });
  };
  patch({ working: true, ...(automatic ? {} : { error: undefined }) });
  try {
    if (navigator.locks)
      await navigator.locks.request(keyFor(p), { ifAvailable: true }, async (lock) => {
        if (lock) await run();
        else if (!automatic) throw Error('busy');
      });
    else await run();
  } catch (e) {
    if (!(automatic && interrupted(e))) patch({ error: problem(e) });
  } finally {
    patch({ working: false });
  }
}
vault.onLock(() => useBridge.setState(initial(), true));

export function startCalendarSync() {
  const epoch = vault.epoch;
  let live = true,
    pending = false,
    queued = false;
  async function check() {
    if (!live || epoch !== vault.epoch || !vault.isUnlocked() || document.hidden) return;
    for (const p of providers) {
      const row = await localDb.meta.get(keyFor(p));
      if (!live || epoch !== vault.epoch || !vault.isUnlocked()) return;
      if (row || useBridge.getState()[p].connected) await runBridge(p, { type: 'sync' }, true);
    }
  }
  const tick = () => {
    if (!live || document.hidden) return;
    if (pending) {
      queued = true;
      return;
    }
    pending = true;
    void check()
      .catch(() => {})
      .finally(() => {
        pending = false;
        if (queued) {
          queued = false;
          tick();
        }
      });
  };
  tick();
  const timer = window.setInterval(tick, 60000);
  // Connecting while the vault is saving must resume as soon as both queues settle.
  const resume = () => {
    if (
      ready() &&
      providers.some((p) => {
        const { connected, working, syncedAt } = useBridge.getState()[p];
        return connected && !working && !syncedAt;
      })
    )
      tick();
  };
  const off = useSyncStatus.subscribe((next, prev) => {
    if (next.state === 'idle' && next.lastSyncAt && !prev.lastSyncAt) tick();
    else if (prev.state !== next.state || next.pending !== prev.pending) resume();
  });
  const offSave = useSaveStatus.subscribe(resume);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('online', tick);
  return () => {
    live = false;
    off();
    offSave();
    window.clearInterval(timer);
    window.removeEventListener('online', tick);
    document.removeEventListener('visibilitychange', tick);
  };
}
