import { create } from 'zustand';
import {
  LEGAL_VERSION,
  type RememberDevice,
  MeResponse,
  LoginResponse,
  PreloginResponse,
  UnlockResponse,
  b64u,
  aadWrap,
} from '@terafolio/shared';
import {
  bindAccount,
  invalidateRequests,
  api,
  ApiError,
  isUnreachable,
  NetworkError,
  submit,
} from '../../api/client';
import { passwordKeys } from '../../crypto/kdf';
import { unwrapDek } from '../../crypto/dek';
import { vault } from '../../local/vault';
import { localDb, wipeLocal } from '../../local/db';
import { adoptLegacyDb, leaveLegacyDb } from '../../local/legacy-db';
import { forgetHadAccount, hadAccountHere, markHadAccount } from '../../local/had-account';
import { hasPin } from '../../local/pin';
import { skipPin, unlockDevice } from '../../local/shortcut';
import { saveQueue, useSaveStatus } from '../../local/save-queue';
import { loadAll } from '../../local/entities';
import { createSyncEngine, type SyncEngine } from '../../sync/engine';
import { useSyncStatus } from '../../sync/status';
import { nextOnboardingStep } from '../onboarding/onboarding-flow';
import { FormError, type Factor } from '../forms';
import { HOME_PATH } from '../../shell/nav';
import { t } from '../../text/ro';
import { broadcastLock } from '../../lock/broadcast';
import { clearToasts, toast } from '../../ui';
import { TERMS_UPDATE_ROUTE } from '../legal/legal-meta';

type Input = {
  online: boolean;
  me: MeResponse | Pick<MeResponse, 'stage' | 'userId'> | 'unauthorized' | 'offline';
  local: {
    userId?: string;
    /** This device has had an account (survives logout, cleared on account deletion). */
    hadAccount?: boolean;
    hasPin: boolean;
    shortcut?: boolean;
    unlocked?: boolean;
    backupPending?: boolean;
    kitPending?: boolean;
  };
};
export function decideRoute({ me, local }: Input) {
  if (me === 'unauthorized')
    return local.userId || local.hadAccount ? '/autentificare' : '/bun-venit';
  if (me === 'offline') return local.hasPin ? '/deblocare' : '/offline-prima-autentificare';
  if (me.stage === 'onboarding' && 'emailVerified' in me) {
    if (!me.emailVerified) return '/inregistrare/verificare';
    if (!me.totpEnabled) return '/inregistrare/2fa';
    if (!local.unlocked) return '/deblocare?mod=parola';
    return nextOnboardingStep(me, local.hasPin && local.userId === me.userId);
  }
  if (local.backupPending && (!('totpEnabled' in me) || me.totpEnabled)) {
    return '/inregistrare/coduri';
  }
  if (local.unlocked) {
    if (local.kitPending && (!('recoverySet' in me) || me.recoverySet)) {
      return '/inregistrare/kit-recuperare';
    }
    if ('emailVerified' in me) {
      return (
        nextOnboardingStep(me, !!(local.hasPin || local.shortcut) && local.userId === me.userId) ??
        HOME_PATH
      );
    }
    return HOME_PATH;
  }
  return (local.hasPin || local.shortcut) && local.userId === me.userId
    ? '/deblocare'
    : '/deblocare?mod=parola';
}
async function withReplicaLock<T>(fn: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) {
    return navigator.locks.request('terafolio-replica', { signal: AbortSignal.timeout(3000) }, fn);
  }
  return fn();
}
/**
 * Leaves nothing on this device. A sleeping tab keeps its lock for as long as it stays open, but it
 * saved everything when it was hidden and writes nothing meanwhile: the wipe goes on without it.
 */
const wipeReplica = (wipe: () => Promise<void>) => withReplicaLock(wipe).catch(wipe);
type Session = {
  route: string;
  me: MeResponse | null;
  epoch: number;
  engine?: SyncEngine;
  signingOut?: boolean;
  resumeDevice?: boolean;
};
export const useSession = create<Session>(() => ({ route: '', me: null, epoch: 0 }));
const set = useSession.setState;
bindAccount(() => vault.userId ?? useSession.getState().me?.userId ?? null);
export const checkpoint = (kind: 'kit' | 'backup', id: string) => kind + '-pending-' + id;
export async function markPending(kind: 'kit' | 'backup', pending: boolean) {
  const owner = vault.userId ?? useSession.getState().me?.userId;
  if (!owner) throw Error('locked');
  const key = checkpoint(kind, owner);
  if (pending) await localDb.meta.put({ key, value: 1 });
  else await localDb.meta.delete(key);
}
/**
 * Whose session this browser has. It is not always the account whose data is here: a sign-in that
 * was refused, or not finished, replaces only the session.
 */
export const rememberSession = (userId: string) =>
  localDb.meta.put({ key: 'sessionUserId', value: userId }).catch(() => {});
async function fetchMe() {
  const me = await api.get('/auth/me', MeResponse);
  await rememberSession(me.userId);
  return me;
}
export async function refreshMe() {
  const me = await fetchMe();
  if (vault.userId && me.userId !== vault.userId) throw new FormError(t.errors.unauthorized);
  set({ me });
  return me;
}
export async function refreshMeIfOnline() {
  if (!navigator.onLine) return null;
  try {
    return await refreshMe();
  } catch (e) {
    if ((e instanceof ApiError && e.status === 401) || e instanceof FormError) {
      globalThis.window?.dispatchEvent(new Event('tf-unauthorized'));
    } else if (!(e instanceof NetworkError)) {
      return null;
    }
    return null;
  }
}
let bootId = 0;
let starting: { id: number; task: Promise<void> } | undefined;
export function boot(allowResume = true) {
  if (useSession.getState().signingOut || vault.isUnlocked()) return Promise.resolve();
  if (starting?.id === bootId) return starting.task;
  const id = ++bootId;
  const task = readSession(id, allowResume).finally(() => {
    if (starting?.id === id) starting = undefined;
  });
  starting = { id, task };
  return task;
}

// A sign-in page can be restored from browser history, or have been open
// while the same browser signed in elsewhere. Do not clear an in-progress
// form on focus unless the server actually has a complete session.
export async function checkReturningSession() {
  const before = useSession.getState();
  if (
    !navigator.onLine ||
    before.me ||
    before.signingOut ||
    vault.isUnlocked() ||
    (before.route !== '/autentificare' && before.route !== '/bun-venit')
  )
    return;
  try {
    const me = await fetchMe();
    if (before === useSession.getState() && me.stage === 'full') await boot();
  } catch {
    // No active session, or temporarily offline. Keep the existing screen.
  }
}

async function readSession(id: number, allowResume: boolean) {
  const epoch = vault.epoch;
  set({ me: null, route: '', resumeDevice: false });
  try {
    // After a failed start the database stays closed until it is told to open: this is the retry.
    if (!localDb.isOpen()) await localDb.open();
    const owner = await localDb.meta.get('userId');
    const pin = await localDb.device.get('pin');
    const userId = owner ? String(owner.value) : undefined;
    let me: MeResponse | 'unauthorized' | 'offline' = 'offline';
    if (navigator.onLine) {
      try {
        me = await fetchMe();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) me = 'unauthorized';
        else if (!isUnreachable(e)) throw e;
      }
    }
    const targetUserId = typeof me === 'object' ? me.userId : userId;
    const backupPending = targetUserId
      ? Boolean(await localDb.meta.get(checkpoint('backup', targetUserId)))
      : false;
    const kitPending = targetUserId
      ? Boolean(await localDb.meta.get(checkpoint('kit', targetUserId)))
      : false;
    const shortcut = userId ? await localDb.shortcut.get(userId) : undefined;
    const local = {
      userId,
      hadAccount: Boolean(userId) || hadAccountHere(),
      hasPin: !!pin && pin.userId === userId,
      shortcut: !!shortcut,
      unlocked: vault.isUnlocked(),
      backupPending,
      kitPending,
    };
    if (id !== bootId || epoch !== vault.epoch || vault.isUnlocked()) return;
    set({
      me: typeof me === 'object' ? me : null,
      resumeDevice:
        allowResume &&
        typeof me === 'object' &&
        me.stage === 'full' &&
        me.rememberDevice === 'always' &&
        me.userId === userId &&
        me.emailVerified &&
        me.recoverySet &&
        !backupPending &&
        !kitPending &&
        !pin &&
        !!shortcut &&
        !shortcut.locked,
      route: decideRoute({ online: navigator.onLine, me, local }) ?? '/autentificare',
    });
  } catch {
    if (id === bootId && epoch === vault.epoch) set({ route: '/indisponibil' });
  }
}

// Only an online boot can arm this path. A stale tab, a manual lock or a
// rejected session must never reopen the vault on the strength of a local flag.
let resuming: number | undefined;
export async function resumeRememberedDevice() {
  const { me, route, resumeDevice, signingOut } = useSession.getState();
  const id = bootId;
  const epoch = vault.epoch;
  if (
    !resumeDevice ||
    !me ||
    signingOut ||
    route !== '/deblocare' ||
    me.rememberDevice !== 'always' ||
    me.stage !== 'full' ||
    vault.isUnlocked() ||
    resuming === id
  )
    return;
  const current = () => id === bootId && epoch === vault.epoch && !useSession.getState().signingOut;
  resuming = id;
  try {
    if (!(await unlockDevice(me.userId, true))) return;
    if (current() && vault.userId === me.userId) await enter();
  } catch (e) {
    if (!current()) return;
    if (vault.isUnlocked()) await lock();
    else if (e instanceof ApiError && e.status === 401) set({ me: null, route: '/autentificare' });
    // Transient network errors leave the one-tap retry available.
  } finally {
    if (resuming === id) resuming = undefined;
    if (current()) set({ resumeDevice: false });
  }
}
export async function openVault(userId: string, _email: string, dekRaw: Uint8Array) {
  try {
    await rememberSession(userId);
    const owner = await localDb.meta.get('userId');
    if (owner && owner.value !== userId) {
      broadcastLock();
      await withReplicaLock(() =>
        localDb.transaction('rw', localDb.tables, async () => {
          if (await localDb.records.where('dirty').equals(1).count())
            throw new FormError(t.access.dirty);
          if ((await localDb.meta.get('userId'))?.value !== owner.value)
            throw new FormError(t.access.dirty);
          await wipeLocal();
        }),
      );
    }
    await vault.unlock({ userId, dekRaw });
    markHadAccount();
  } catch (e) {
    if (vault.isUnlocked()) await vault.lock();
    throw e;
  } finally {
    dekRaw.fill(0);
  }
}
export async function enter() {
  const epoch = vault.epoch;
  const userId = vault.userId;
  if (!vault.isUnlocked() || !userId) return;
  // Every unlock path ends here, so the device remembers it had an account.
  markHadAccount();
  if (navigator.onLine && !useSession.getState().me) void refreshMeIfOnline();
  if (await localDb.meta.get(checkpoint('backup', userId))) {
    set({ route: '/inregistrare/coduri' });
    return;
  }
  if (await localDb.meta.get(checkpoint('kit', userId))) {
    set({ route: '/inregistrare/kit-recuperare' });
    return;
  }
  await loadAll();
  if (!vault.isUnlocked() || epoch !== vault.epoch) return;
  void navigator.storage?.persist?.().catch(() => {});
  useSession.getState().engine?.stop();
  const engine = createSyncEngine();
  engine.start();
  // The data is loaded first, so an account that does not accept new legal documents can still
  // export a backup and delete itself from the update screen.
  set({ route: termsAccepted(userId) ? HOME_PATH : TERMS_UPDATE_ROUTE, engine });
}
// Opened while the server was down, the app does not know yet if the 2FA is being reset or if the
// terms are new. No "online" event says that the server is back: the first good sync does.
useSyncStatus.subscribe(({ state }, previous) => {
  if (state === 'idle' && previous.state === 'syncing' && !useSession.getState().me)
    void refreshMeIfOnline();
});
/** Offline the version is unknown: the next online unlock asks again. */
function termsAccepted(userId: string) {
  const { me } = useSession.getState();
  return !me || me.userId !== userId || me.termsVersion === LEGAL_VERSION;
}
/** Records the acceptance of the legal documents in force, then opens the workspace. */
export async function acceptTerms() {
  await submit('/auth/terms', { version: LEGAL_VERSION });
  await refreshMe();
  if (!vault.isUnlocked()) return;
  if (useSession.getState().engine) set({ route: HOME_PATH });
  else await enter();
}
export async function advance(replacePin = false) {
  const me = await refreshMe();
  if (me.totpEnabled && (await localDb.meta.get(checkpoint('backup', me.userId)))) {
    set({ route: '/inregistrare/coduri' });
    return;
  }
  if (me.stage === 'full' && !vault.isUnlocked()) {
    set({ route: '/deblocare?mod=parola' });
    return;
  }
  if (me.recoverySet && (await localDb.meta.get(checkpoint('kit', me.userId)))) {
    set({ route: '/inregistrare/kit-recuperare' });
    return;
  }
  const skipped =
    me.stage === 'full' &&
    vault.isUnlocked() &&
    !!(await localDb.shortcut.get(me.userId)) &&
    !(await hasPin(me.userId));
  // A fresh login (including recovery) has a different session contribution.
  if (skipped) await skipPin(true);
  const next = nextOnboardingStep(me, skipped || (!replacePin && (await hasPin(me.userId))));
  if (next) {
    if (
      (next === '/inregistrare/kit-recuperare' || next === '/inregistrare/pin') &&
      !vault.isUnlocked()
    ) {
      set({ route: '/deblocare?mod=parola' });
      return;
    }
    set({ route: next });
  } else {
    await enter();
  }
}
export async function signIn(
  email: string,
  password: string,
  factor?: Factor,
  rememberDevice?: RememberDevice,
) {
  const pre = await api.post('/auth/prelogin', { email }, PreloginResponse);
  const { authKey, kek } = await passwordKeys(password, b64u.decode(pre.kdfSalt), pre.kdfParams);
  try {
    const result = await api.post(
      '/auth/login',
      { email, authKey: b64u.encode(authKey), ...factor, rememberDevice },
      LoginResponse,
    );
    set({ me: null });
    if (result.wrappedDekPassword) {
      const raw = await unwrapDek(
        kek,
        result.wrappedDekPassword,
        aadWrap(result.userId, 'password'),
      );
      await openVault(result.userId, email, raw);
    }
    await advance();
  } finally {
    authKey.fill(0);
  }
}
export async function unlockPassword(me: MeResponse, password: string) {
  const { authKey, kek } = await passwordKeys(password, b64u.decode(me.kdfSalt), me.kdfParams);
  try {
    const result = await api.post(
      '/auth/unlock',
      { authKey: b64u.encode(authKey) },
      UnlockResponse,
      { 'X-Terafolio-User': me.userId },
    );
    if (result.userId !== me.userId) throw new FormError(t.errors.unauthorized);
    await openVault(
      me.userId,
      me.email,
      await unwrapDek(kek, result.wrappedDekPassword, aadWrap(me.userId, 'password')),
    );
  } finally {
    authKey.fill(0);
  }
}
export async function logout() {
  const { userId, deviceId, epoch } = vault;
  if (!userId || !vault.isUnlocked()) throw new FormError(t.errors.unauthorized);
  await saveQueue.flush();
  // Edits that a tab with an older version did not send are sent now, with the others.
  await adoptLegacyDb(localDb);
  await useSession.getState().engine?.syncNow();
  if (
    useSaveStatus.getState().state === 'error' ||
    (await localDb.records.where('dirty').equals(1).count())
  )
    throw new FormError(t.access.dirty);
  try {
    if (vault.epoch !== epoch || !vault.isUnlocked()) throw new FormError(t.errors.unauthorized);
    await submit('/auth/logout');
  } catch (e) {
    if (e instanceof NetworkError) {
      if (vault.epoch !== epoch) return;
      await lock();
      toast(
        'Seiful este blocat. Pentru a închide sesiunea, reconectează-te la internet și repetă deconectarea.',
        { tone: 'warning' },
      );
      return;
    }
    if (!(e instanceof ApiError && e.status === 401)) throw e;
  }
  if (vault.epoch !== epoch) return;
  // Navigating away from sign-in can abort a pending IndexedDB transaction. Keep
  // the gate closed until the old replica and its unlock credentials are gone.
  set({ signingOut: true });
  try {
    await lock();
    await wipeReplica(() =>
      localDb.transaction('rw', localDb.tables, async () => {
        const [owner, device] = await localDb.meta.bulkGet(['userId', 'deviceId']);
        if (owner?.value !== userId || device?.value !== deviceId) return;
        if (
          useSaveStatus.getState().state === 'error' ||
          (await localDb.records.where('dirty').equals(1).count())
        )
          throw new FormError(t.access.dirty);
        await wipeLocal();
      }),
    );
    await leaveLegacyDb(userId);
  } finally {
    set({ route: '/autentificare', me: null, signingOut: false });
  }
}
/** Whose data are here, and whether the session that has just ended was of somebody else. */
async function localOwner() {
  const [owner, session] = (await localDb.meta.bulkGet(['userId', 'sessionUserId'])).map(
    (row) => row?.value,
  );
  const unsynced = () => localDb.records.where('dirty').equals(1).count();
  // A browser that comes from an older version does not know whose session it had: then it keeps
  // what is not on the server yet.
  return { owner, another: !!owner && (session ? owner !== session : (await unsynced()) > 0) };
}
/**
 * The server account no longer exists: lock, then wipe what this device has of it, with the
 * unsynced edits (they have nowhere to go), and return to the login screen.
 */
let deletingAccount: Promise<boolean> | null = null;
/**
 * Locks, wipes this device and returns to sign-in. The deletion signal can arrive twice (sync
 * engine and API client): concurrent calls share one run, and only the first resolves `true`.
 * `false` also when the account had nothing here.
 */
export async function accountDeleted(): Promise<boolean> {
  if (deletingAccount) {
    await deletingAccount;
    return false;
  }
  deletingAccount = (async () => {
    const ownerNow = async () => (await localDb.meta.get('userId'))?.value;
    const { owner, another } = await localOwner().catch(async (error: unknown) => {
      // Storage that cannot be read must not leave the records on the screen.
      await lock();
      throw error;
    });
    if (another) {
      // Whoever the data here belong to only has to sign in again.
      globalThis.window?.dispatchEvent(new Event('tf-unauthorized'));
      return false;
    }
    // The server says it at every start until somebody signs in again. With nothing left here the
    // other tabs stay as they are: locked every time, two tabs would restart each other for ever.
    const here = vault.isUnlocked() || hadAccountHere() || !!owner;
    const wipe = () =>
      wipeReplica(() =>
        localDb.transaction('rw', localDb.tables, async () => {
          // Somebody else may have signed in here while this waited.
          if ((await ownerNow()) === owner) await wipeLocal();
        }),
      );
    if (here) {
      // The lock screen must not show meanwhile: the PIN still opens until the wipe is done.
      set({ signingOut: true });
      try {
        await lock();
        // First, because the window can be closed while the older copy below waits for a sleeping
        // tab.
        await wipe();
        forgetHadAccount();
        set({ route: '/bun-venit', me: null });
      } finally {
        set({ signingOut: false });
      }
    }
    await leaveLegacyDb(owner, true);
    // A tab that started in between may have moved the older copy here.
    if (owner && (await ownerNow()) === owner) await wipe();
    return here;
  })();
  try {
    return await deletingAccount;
  } finally {
    deletingAccount = null;
  }
}
export async function lock(remote = false) {
  ++bootId;
  const userId = vault.userId;
  const rememberLock =
    !remote && userId
      ? localDb.shortcut.update(userId, { locked: true }).catch(() => 0)
      : undefined;
  invalidateRequests();
  if (!remote) broadcastLock();
  await Promise.all([vault.lock(), rememberLock]);
}
vault.onLock(() => {
  const { engine, me, route } = useSession.getState();
  engine?.stop();
  clearToasts();
  const needsPassword =
    (me !== null && !me.recoverySet) ||
    route === '/inregistrare/kit-recuperare' ||
    route === '/inregistrare/pin';
  const nextRoute =
    me?.stage === 'onboarding'
      ? '/autentificare'
      : needsPassword
        ? '/deblocare?mod=parola'
        : '/deblocare';
  set({
    route: nextRoute,
    resumeDevice: false,
    engine: undefined,
    epoch: vault.epoch,
  });
});
