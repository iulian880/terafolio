import { create } from 'zustand';
import {
  MeResponse,
  LoginResponse,
  PreloginResponse,
  UnlockResponse,
  b64u,
  aadWrap,
} from '@dc/shared';
import { api, ApiError, NetworkError, submit } from '../../api/client';
import { passwordKeys } from '../../crypto/kdf';
import { unwrapDek } from '../../crypto/dek';
import { vault } from '../../local/vault';
import { localDb, wipeLocal } from '../../local/db';
import { clearPin, hasPin } from '../../local/pin';
import { saveQueue, useSaveStatus } from '../../local/save-queue';
import { loadAll } from '../../local/entities';
import { createSyncEngine, type SyncEngine } from '../../sync/engine';
import { nextOnboardingStep } from '../onboarding/onboarding-flow';
import { FormError, type Factor } from '../forms';
import { t } from '../../text/ro';
import { broadcastLock } from '../../lock/broadcast';
import { clearToasts } from '../../ui';

type Input = {
  online: boolean;
  me: MeResponse | Pick<MeResponse, 'stage' | 'userId'> | 'unauthorized' | 'offline';
  local: { userId?: string; hasPin: boolean };
};
export function decideRoute({ me, local }: Input) {
  if (me === 'unauthorized') return '/autentificare';
  if (me === 'offline') return local.hasPin ? '/deblocare' : '/offline-prima-autentificare';
  if (me.stage === 'onboarding' && 'emailVerified' in me)
    return nextOnboardingStep(me, local.hasPin);
  return local.hasPin && local.userId === me.userId ? '/deblocare' : '/deblocare?mod=parola';
}
type Session = { route: string; me: MeResponse | null; epoch: number; engine?: SyncEngine };
export const useSession = create<Session>(() => ({ route: '', me: null, epoch: 0 }));
const set = useSession.setState;
export async function refreshMe() {
  const me = await api.get('/auth/me', MeResponse);
  set({ me });
  return me;
}
export async function boot() {
  const epoch = vault.epoch;
  try {
    const owner = await localDb.meta.get('userId');
    const pin = await localDb.device.get('pin');
    const userId = owner ? String(owner.value) : undefined;
    const local = { userId, hasPin: !!pin && pin.userId === userId };
    let me: MeResponse | 'unauthorized' | 'offline' = 'offline';
    if (navigator.onLine) {
      try {
        me = await api.get('/auth/me', MeResponse);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) me = 'unauthorized';
        else if (!(e instanceof NetworkError)) throw e;
      }
    }
    if (epoch !== vault.epoch) return;
    set({
      me: typeof me === 'object' ? me : null,
      route: decideRoute({ online: navigator.onLine, me, local }) ?? '/autentificare',
    });
  } catch {
    if (epoch === vault.epoch) set({ route: '/indisponibil' });
  }
}
export async function openVault(userId: string, email: string, dekRaw: Uint8Array) {
  try {
    const owner = await localDb.meta.get('userId');
    if (owner && owner.value !== userId) {
      await localDb.transaction('rw', localDb.tables, async () => {
        if (await localDb.records.where('dirty').equals(1).count())
          throw new FormError(t.access.dirty);
        await wipeLocal();
      });
      broadcastLock();
    }
    await vault.unlock({ userId, dekRaw });
    await localDb.meta.put({ key: 'email', value: email });
  } catch (e) {
    dekRaw.fill(0);
    if (vault.isUnlocked()) await vault.lock();
    throw e;
  }
}
export async function enter() {
  const epoch = vault.epoch;
  await loadAll();
  if (!vault.isUnlocked() || epoch !== vault.epoch) return;
  void navigator.storage?.persist?.().catch(() => {});
  useSession.getState().engine?.stop();
  const engine = createSyncEngine();
  engine.start();
  set({ route: '/setari/profil', engine });
}
export async function advance() {
  const me = await refreshMe();
  if (me.stage === 'full' && !vault.isUnlocked()) {
    set({ route: '/deblocare?mod=parola' });
    return;
  }
  const next = nextOnboardingStep(me, await hasPin());
  if (next) set({ route: next });
  else await enter();
}
export async function signIn(email: string, password: string, factor?: Factor) {
  const pre = await api.post('/auth/prelogin', { email }, PreloginResponse);
  const { authKey, kek } = await passwordKeys(password, b64u.decode(pre.kdfSalt), pre.kdfParams);
  try {
    const result = await api.post(
      '/auth/login',
      { email, authKey: b64u.encode(authKey), ...factor },
      LoginResponse,
    );
    if (result.stage === 'full' && result.wrappedDekPassword) {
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
  await saveQueue.flush();
  await useSession.getState().engine?.syncNow();
  if (
    useSaveStatus.getState().state === 'error' ||
    (await localDb.records.where('dirty').equals(1).count())
  )
    throw new FormError(t.access.dirty);
  await submit('/auth/logout');
  await clearPin();
  await lock();
  set({ route: '/autentificare', me: null });
}
export async function lock(remote = false) {
  if (!remote) broadcastLock();
  await vault.lock();
}
vault.onLock(() => {
  const { engine, me } = useSession.getState();
  engine?.stop();
  clearToasts();
  set({
    route: me?.stage === 'onboarding' ? '/autentificare' : '/deblocare',
    engine: undefined,
    epoch: vault.epoch,
  });
});
