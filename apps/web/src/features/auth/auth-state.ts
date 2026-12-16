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
} from '@dc/shared';
import {
  bindAccount,
  invalidateRequests,
  api,
  ApiError,
  NetworkError,
  submit,
} from '../../api/client';
import { passwordKeys } from '../../crypto/kdf';
import { unwrapDek } from '../../crypto/dek';
import { vault } from '../../local/vault';
import { localDb, wipeLocal } from '../../local/db';
import { forgetHadAccount, hadAccountHere, markHadAccount } from '../../local/had-account';
import { hasPin } from '../../local/pin';
import { skipPin } from '../../local/shortcut';
import { saveQueue, useSaveStatus } from '../../local/save-queue';
import { loadAll } from '../../local/entities';
import { createSyncEngine, type SyncEngine } from '../../sync/engine';
import { nextOnboardingStep } from '../onboarding/onboarding-flow';
import { FormError, type Factor } from '../forms';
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
        '/biblioteca'
      );
    }
    return '/biblioteca';
  }
  return (local.hasPin || local.shortcut) && local.userId === me.userId
    ? '/deblocare'
    : '/deblocare?mod=parola';
}
async function withReplicaLock<T>(fn: () => Promise<T>): Promise<T> {
  if (globalThis.navigator?.locks) {
    return navigator.locks.request('dc-replica', { signal: AbortSignal.timeout(3000) }, fn);
  }
  return fn();
}
type Session = {
  route: string;
  me: MeResponse | null;
  epoch: number;
  engine?: SyncEngine;
  signingOut?: boolean;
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
export async function refreshMe() {
  const me = await api.get('/auth/me', MeResponse);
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
      globalThis.window?.dispatchEvent(new Event('dc-unauthorized'));
    } else if (!(e instanceof NetworkError)) {
      return null;
    }
    return null;
  }
}
export async function boot() {
  const epoch = vault.epoch;
  set({ me: null, route: '' });
  try {
    const owner = await localDb.meta.get('userId');
    const pin = await localDb.device.get('pin');
    const userId = owner ? String(owner.value) : undefined;
    let me: MeResponse | 'unauthorized' | 'offline' = 'offline';
    if (navigator.onLine) {
      try {
        me = await api.get('/auth/me', MeResponse);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) me = 'unauthorized';
        else if (!(e instanceof NetworkError)) throw e;
      }
    }
    const targetUserId = typeof me === 'object' ? me.userId : userId;
    const backupPending = targetUserId
      ? Boolean(await localDb.meta.get(checkpoint('backup', targetUserId)))
      : false;
    const kitPending = targetUserId
      ? Boolean(await localDb.meta.get(checkpoint('kit', targetUserId)))
      : false;
    const local = {
      userId,
      hadAccount: Boolean(userId) || hadAccountHere(),
      hasPin: !!pin && pin.userId === userId,
      shortcut: !!userId && !!(await localDb.shortcut.get(userId)),
      unlocked: vault.isUnlocked(),
      backupPending,
      kitPending,
    };
    if (epoch !== vault.epoch || vault.isUnlocked()) return;
    set({
      me: typeof me === 'object' ? me : null,
      route: decideRoute({ online: navigator.onLine, me, local }) ?? '/autentificare',
    });
  } catch {
    if (epoch === vault.epoch) set({ route: '/indisponibil' });
  }
}
export async function openVault(userId: string, _email: string, dekRaw: Uint8Array) {
  try {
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
  set({ route: termsAccepted(userId) ? '/biblioteca' : TERMS_UPDATE_ROUTE, engine });
  if (navigator.onLine && !useSession.getState().me) {
    void refreshMeIfOnline();
  }
}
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
  if (useSession.getState().engine) set({ route: '/biblioteca' });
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
      { 'X-DC-User': me.userId },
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
    await withReplicaLock(() =>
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
  } finally {
    set({ route: '/autentificare', me: null, signingOut: false });
  }
}
/**
 * The server account no longer exists: lock, then wipe this device unconditionally (unsynced
 * edits have nowhere to go) and return to the login screen.
 */
let deletingAccount: Promise<void> | null = null;
/**
 * Locks, wipes this device and returns to sign-in. The deletion signal can arrive twice (sync
 * engine and API client): concurrent calls share one run, and only the first resolves `true`.
 */
export async function accountDeleted(): Promise<boolean> {
  if (deletingAccount) {
    await deletingAccount;
    return false;
  }
  deletingAccount = (async () => {
    await lock();
    await withReplicaLock(() => wipeLocal());
    forgetHadAccount();
    set({ route: '/bun-venit', me: null });
  })();
  try {
    await deletingAccount;
    return true;
  } finally {
    deletingAccount = null;
  }
}
export async function lock(remote = false) {
  invalidateRequests();
  if (!remote) broadcastLock();
  await vault.lock();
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
    engine: undefined,
    epoch: vault.epoch,
  });
});
