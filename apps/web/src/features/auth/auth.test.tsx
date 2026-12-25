import 'fake-indexeddb/auto';
import { locks } from 'node:worker_threads';
import Dexie from 'dexie';
import { afterEach, it, expect, onTestFinished, vi } from 'vitest';
import { cleanup, render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { MemoryRouter, Route, RouterProvider, Routes, createMemoryRouter } from 'react-router';
import {
  accountDeleted,
  advance,
  boot,
  checkReturningSession,
  lock,
  resumeRememberedDevice,
  checkpoint,
  decideRoute,
  enter,
  logout,
  openVault,
  unlockPassword,
  useSession,
} from './auth-state';
import { AuthGate } from './AuthGate';
import { routes } from '../../router';
import { PendingTotpResetBanner } from '../recovery/PendingTotpResetBanner';
import { vault } from '../../local/vault';
import { api, NetworkError } from '../../api/client';
import { createAccountKeys } from '../../crypto/account';
import { b64u, KDF_DEFAULT, LEGAL_VERSION, PROFILE_ID, type MeResponse } from '@terafolio/shared';
import { LocalDb, localDb, wipeLocal } from '../../local/db';
import { adoptLegacyDb } from '../../local/legacy-db';
import { setPin, unlockWithPin } from '../../local/pin';
import { skipPin, unlockDevice } from '../../local/shortcut';
import { useEntities } from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { useSyncStatus } from '../../sync/status';
import { forgetHadAccount, hadAccountHere, markHadAccount } from '../../local/had-account';
import { ApiError } from '../../api/client';

afterEach(async () => {
  cleanup();
  await vault.lock();
  await wipeLocal();
  useSession.setState({ me: null, route: '', engine: undefined });
  vi.restoreAllMocks();
  forgetHadAccount();
  await Dexie.delete('dosare-clienti');
});
const full = { stage: 'full', userId: 'u1' } as const;
const account = (userId: string): MeResponse => ({
  userId,
  email: 'a@example.org',
  stage: 'full',
  emailVerified: true,
  totpEnabled: true,
  recoverySet: true,
  kdfSalt: b64u.encode(new Uint8Array(16)),
  kdfParams: KDF_DEFAULT,
  pendingTotpReset: null,
  termsVersion: LEGAL_VERSION,
});
/** A tab of an older version signs in again after the move: the old database is back. */
async function olderTab(userId: string, ...dirty: (0 | 1)[]) {
  const old = new Dexie('dosare-clienti');
  old.version(3).stores({
    records: '&id, seq, dirty',
    meta: '&key',
    device: '&key',
    blobs: '&id, lastAccessedAt, pinned',
    shortcut: '&userId',
  });
  await old.table('records').bulkPut(dirty.map((value, i) => ({ id: 'r' + i, dirty: value })));
  await old.table('meta').bulkPut([
    { key: 'userId', value: userId },
    { key: 'lastSeq', value: 9 },
  ]);
  await old.table('device').put({ key: 'pin', userId });
  await old.table('blobs').put({ id: 'consent', lastAccessedAt: 1, pinned: 1 });
  old.close();
  /** What is left in it; nothing when it is gone. */
  return async () => {
    if (!(await Dexie.exists('dosare-clienti'))) return null;
    await old.open();
    const rows = await Promise.all(old.tables.map((table) => table.toArray()));
    old.close();
    return rows.flat();
  };
}
it('deleting the account also removes what an older version still had to sync', async () => {
  await localDb.meta.put({ key: 'userId', value: 'ana' });
  const left = await olderTab('ana', 1);
  await accountDeleted();
  expect(await left()).toBeNull();
});
it('a deletion announced after signing out here removes the copy of an older tab, except edits', async () => {
  const synced = await olderTab('ana', 0);
  await accountDeleted();
  expect(await synced()).toBeNull();
  // Announced again at every visit to the sign-in page: by now they may be another account's.
  const left = await olderTab('bogdan', 0, 1);
  await accountDeleted();
  expect(await left()).toEqual([
    { id: 'r1', dirty: 1 },
    { key: 'userId', value: 'bogdan' },
  ]);
});
it('deleting the account leaves nothing for a tab that starts at the same moment', async () => {
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'locks'));
  await localDb.meta.put({ key: 'userId', value: 'ana' });
  await olderTab('ana', 0, 1);
  const starting = new LocalDb();
  starting.on('ready', adoptLegacyDb, true);
  // It waits for its turn at the old database, behind the deletion.
  await Promise.all([accountDeleted(), starting.open()]);
  starting.close();
  for (const table of localDb.tables) expect(await table.count()).toBe(0);
});
it('deleting the account empties this browser at once, while an older tab sleeps', async () => {
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'locks'));
  markHadAccount();
  await localDb.meta.put({ key: 'userId', value: 'ana' });
  await localDb.device.put({ key: 'pin', userId: 'ana' } as never);
  const left = await olderTab('ana', 1);
  let wake!: () => void;
  const sleep = locks.request('dc-replica', () => new Promise<void>((done) => (wake = done)));
  const deleting = accountDeleted();
  // The window can be closed from here on: nothing may still depend on the sleeping tab.
  await waitFor(() => expect(useSession.getState().route).toBe('/bun-venit'));
  for (const table of localDb.tables) expect(await table.count()).toBe(0);
  expect(hadAccountHere()).toBe(false);
  await waitFor(async () => expect(await left()).toEqual([]));
  wake();
  await Promise.all([sleep, deleting]);
  expect(await left()).toBeNull();
});
it.each([
  ['deleting the account', accountDeleted, '/bun-venit'],
  ['signing out', logout, '/autentificare'],
])(
  '%s empties this browser even if another tab sleeps with the vault open',
  async (_, leave, route) => {
    await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    await setPin('124678');
    vi.spyOn(api, 'post').mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
    onTestFinished(() => void Reflect.deleteProperty(navigator, 'locks'));
    let wake!: () => void;
    const sleep = locks.request(
      'terafolio-replica',
      { mode: 'shared' },
      () => new Promise<void>((done) => (wake = done)),
    );
    await leave();
    expect(useSession.getState().route).toBe(route);
    for (const table of localDb.tables) expect(await table.count()).toBe(0);
    wake();
    await sleep;
  },
);
it('deleting the account leaves whoever signs in while it waits for a sleeping tab', async () => {
  Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  onTestFinished(() => void Reflect.deleteProperty(navigator, 'locks'));
  await localDb.meta.put({ key: 'userId', value: 'ana' });
  let wake!: () => void;
  const sleep = locks.request(
    'terafolio-replica',
    { mode: 'shared' },
    () => new Promise<void>((done) => (wake = done)),
  );
  const deleting = accountDeleted();
  await waitFor(async () => expect((await locks.query()).pending).toHaveLength(1));
  await localDb.meta.put({ key: 'userId', value: 'bogdan' });
  await deleting;
  expect(await localDb.meta.get('userId')).toEqual({ key: 'userId', value: 'bogdan' });
  wake();
  await sleep;
});
it.each([
  [
    'was refused here',
    () => expect(openVault('bogdan', '', new Uint8Array(32))).rejects.toThrow(/nesincronizate/),
  ],
  [
    'did not finish signing in here',
    async () => {
      const me = { userId: 'bogdan', stage: 'onboarding', emailVerified: false };
      vi.spyOn(api, 'get').mockResolvedValueOnce(me);
      await boot();
    },
  ],
])("the deletion of an account that %s leaves this device's own data", async (_, visit) => {
  const dekRaw = () => crypto.getRandomValues(new Uint8Array(32));
  await openVault('ana', '', dekRaw());
  await localDb.records.put({ id: 'r1', dirty: 1 } as never);
  await vault.lock();
  await visit();
  expect(await accountDeleted()).toBe(false);
  expect(await localDb.records.count()).toBe(1);
  expect(hadAccountHere()).toBe(true);

  // Opened offline with the PIN, it has to sign in again before it can sync.
  await vault.unlock({ userId: 'ana', dekRaw: dekRaw() });
  const signIn = vi.fn();
  window.addEventListener('tf-unauthorized', signIn, { once: true });
  expect(await accountDeleted()).toBe(false);
  expect(signIn).toHaveBeenCalledOnce();
  expect(await localDb.records.count()).toBe(1);

  await openVault('ana', '', dekRaw());
  expect(await accountDeleted()).toBe(true);
  expect(await localDb.records.count()).toBe(0);
});
it('keeps what is not on the server until it is known whose session was here', async () => {
  // Opened last with a version that did not write that down.
  await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await localDb.records.put({ id: 'r1', dirty: 1 } as never);
  await vault.lock();
  expect(await accountDeleted()).toBe(false);
  expect(await localDb.records.count()).toBe(1);

  // Synced: at worst the person signs in again and downloads it.
  await localDb.records.update('r1', { dirty: 0 });
  expect(await accountDeleted()).toBe(true);
  for (const table of localDb.tables) expect(await table.count()).toBe(0);
});
it('a deletion closes the vault even if this browser can no longer read its storage', async () => {
  await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  vi.spyOn(localDb.meta, 'bulkGet').mockRejectedValueOnce(Error('storage'));
  await expect(accountDeleted()).rejects.toThrow('storage');
  expect(vault.isUnlocked()).toBe(false);
});
it('deleting the account leaves no trace of it while a frozen tab holds the old database', async () => {
  await localDb.meta.put({ key: 'userId', value: 'ana' });
  const left = await olderTab('ana', 1);
  vi.spyOn(Dexie, 'delete').mockReturnValue(Dexie.Promise.reject(Error('blocked')));
  await accountDeleted();
  expect(await left()).toEqual([]);
});
it("deleting the account leaves another account's edits where they wait", async () => {
  await localDb.meta.put({ key: 'userId', value: 'ana' });
  const left = await olderTab('bogdan', 1, 0);
  await accountDeleted();
  expect(await localDb.meta.count()).toBe(0);
  expect(await left()).toHaveLength(6);
});
it('signing out first sends what an older tab did not, then leaves nothing of either', async () => {
  await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  vi.spyOn(api, 'post').mockResolvedValue(undefined);
  const left = await olderTab('ana', 0, 1);
  await expect(logout()).rejects.toThrow(/modificări nesincronizate/);
  expect(vault.isUnlocked()).toBe(true);
  expect((await localDb.records.toArray()).map((record) => record.id)).toEqual(['r1']);

  const syncNow = vi.fn(async () => {
    await localDb.records.toCollection().modify({ dirty: 0 });
  });
  useSession.setState({ engine: { syncNow, stop: vi.fn() } as never });
  await logout();
  expect(syncNow).toHaveBeenCalledOnce();
  expect(await localDb.records.count()).toBe(0);
  expect(await localDb.meta.count()).toBe(0);
  expect(await left()).toBeNull();
});
it('opens the local database again when the person retries after a failed start', async () => {
  vi.spyOn(api, 'get').mockRejectedValue(new ApiError(401, 'unauthorized'));
  localDb.close({ disableAutoOpen: false });
  vi.spyOn(Dexie, 'exists').mockRejectedValueOnce(Error('another tab holds it'));
  await boot();
  expect(useSession.getState().route).toBe('/indisponibil');
  await boot();
  expect(useSession.getState().route).toBe('/bun-venit');
});
it.each([
  ['restarts', new ApiError(502, 'internal')],
  ['fails', new ApiError(500, 'internal')],
])('opens with the PIN while the server %s, as without internet', async (_, answer) => {
  const me = account('ana');
  await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await setPin('3412');
  await vault.lock();
  const get = vi.spyOn(api, 'get').mockRejectedValue(answer);
  vi.spyOn(api, 'events').mockReturnValue(() => {});
  await boot();
  expect(useSession.getState().route).toBe('/deblocare');
  await unlockWithPin('3412', Date.now());
  await enter();
  await waitFor(() => expect(useSyncStatus.getState().state).toBe('error'));
  expect(useSession.getState()).toMatchObject({ route: '/astazi', me: null });

  // Nothing announces that the server is back: the first good sync also asks for the account.
  get.mockImplementation(((path: string) =>
    Promise.resolve(
      path === '/auth/me' ? me : { records: [], lastSeq: 0, hasMore: false },
    )) as never);
  await useSession.getState().engine?.syncNow();
  await waitFor(() => expect(useSession.getState().me).toEqual(me));
});
it('asks for the account also while the recovery kit waits to be saved', async () => {
  const me = account('ana');
  await localDb.meta.put({ key: checkpoint('kit', 'ana'), value: 1 });
  await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  vi.spyOn(api, 'get').mockResolvedValue(me);
  await enter();
  expect(useSession.getState().route).toBe('/inregistrare/kit-recuperare');
  await waitFor(() => expect(useSession.getState().me).toEqual(me));
});
async function remembered() {
  const userId = crypto.randomUUID();
  const me: MeResponse = {
    userId,
    email: 'return@example.org',
    stage: 'full',
    emailVerified: true,
    totpEnabled: false,
    recoverySet: true,
    kdfParams: KDF_DEFAULT,
    kdfSalt: b64u.encode(new Uint8Array(16)),
    pendingTotpReset: null,
    termsVersion: LEGAL_VERSION,
    rememberDevice: 'always',
  };
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ userId, salt: b64u.encode(crypto.getRandomValues(new Uint8Array(32))) });
  await skipPin();
  await vault.lock();
  const get = vi.spyOn(api, 'get').mockResolvedValue(me);
  post.mockClear();
  return { me, get, post };
}
it('resumes only a complete always session for the shortcut owner and respects explicit locks', async () => {
  const { me, get, post } = await remembered();
  for (const change of [
    { rememberDevice: undefined },
    { rememberDevice: '30' },
    { rememberDevice: '90' },
    { userId: crypto.randomUUID() },
    { recoverySet: false },
    { stage: 'onboarding' },
  ]) {
    get.mockResolvedValueOnce({ ...me, ...change });
    await boot();
    expect(useSession.getState().resumeDevice).toBe(false);
  }
  await boot();
  expect(useSession.getState().resumeDevice).toBe(true);
  expect(post).not.toHaveBeenCalled();
  await unlockDevice(me.userId);
  await lock();
  await boot();
  expect(useSession.getState().resumeDevice).toBe(false);
  expect(await unlockDevice(me.userId, true)).toBe(false);
  expect(await unlockDevice(me.userId)).toBe(true);
  await vault.lock();
  await boot();
  expect(useSession.getState().resumeDevice).toBe(true);
});
it('rechecks a restored login without discarding input, and stops if the session is revoked during resume', async () => {
  const { get, post } = await remembered();
  useSession.setState({ me: null, route: '/autentificare' });
  const initial = useSession.getState();
  get.mockRejectedValueOnce(new ApiError(401, 'unauthorized'));
  await checkReturningSession();
  expect(useSession.getState()).toBe(initial);
  await checkReturningSession();
  expect(useSession.getState().resumeDevice).toBe(true);
  post.mockRejectedValueOnce(new ApiError(401, 'unauthorized'));
  await Promise.all([resumeRememberedDevice(), resumeRememberedDevice()]);
  expect(post).toHaveBeenCalledTimes(1);
  expect(vault.isUnlocked()).toBe(false);
  expect(useSession.getState()).toMatchObject({
    route: '/autentificare',
    me: null,
    resumeDevice: false,
  });
});
it('redirects an existing login history entry to the PIN, leaving explicit account switching available', async () => {
  const { me } = await remembered();
  await vault.unlock({ userId: me.userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await setPin('3412');
  await vault.lock();
  await boot();
  const router = createMemoryRouter(routes, {
    initialEntries: [{ pathname: '/autentificare', key: 'previous-login' }],
  });
  const view = render(<RouterProvider router={router} />);
  expect(await screen.findByLabelText('PIN de deblocare')).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: /alt cont/i }));
  expect(await screen.findByLabelText('Adresă de email')).toBeVisible();
  view.unmount();
});
it('offers one-tap unlock only in an online session for the shortcut owner', () => {
  const local = { userId: 'u1', hasPin: false, shortcut: true };
  expect(decideRoute({ online: true, me: full, local })).toBe('/deblocare');
  expect(decideRoute({ online: false, me: 'offline', local })).toBe('/offline-prima-autentificare');
  expect(decideRoute({ online: true, me: 'unauthorized', local })).toBe('/autentificare');
  expect(decideRoute({ online: true, me: { ...full, userId: 'u2' }, local })).toBe(
    '/deblocare?mod=parola',
  );
});
it.each([
  ['unauthorized', true, 'u1', '/autentificare'],
  ['unauthorized', false, undefined, '/bun-venit'],
  [full, true, 'u1', '/deblocare'],
  [full, false, undefined, '/deblocare?mod=parola'],
  [full, true, 'u2', '/deblocare?mod=parola'],
  ['offline', true, 'u1', '/deblocare'],
  ['offline', false, undefined, '/offline-prima-autentificare'],
] as const)('decides route for %o, pin %s', (me, hasPin, userId, route) => {
  expect(decideRoute({ online: me !== 'offline', me, local: { userId, hasPin } })).toBe(route);
});
it('sends a device that once had an account to sign-in, not to the landing page', () => {
  expect(
    decideRoute({ online: true, me: 'unauthorized', local: { hasPin: false, hadAccount: true } }),
  ).toBe('/autentificare');
});
it('password after eviction uses unlock without TOTP and restores access, lock clears sensitive DOM', async () => {
  const keys = await createAccountKeys('test-password-1234');
  const me = {
    ...keys,
    kdfSalt: b64u.encode(keys.kdfSalt),
    email: 'a@example.org',
    stage: 'full' as const,
    emailVerified: true,
    totpEnabled: true,
    recoverySet: true,
    pendingTotpReset: null,
    termsVersion: LEGAL_VERSION,
  };
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ userId: keys.userId, wrappedDekPassword: keys.wrappedDekPassword });
  await unlockPassword(me, 'test-password-1234');
  expect(post.mock.calls.map((c) => c[0])).toEqual(['/auth/unlock']);
  expect(await localDb.meta.get('lastSeq')).toBeUndefined();
  function Private() {
    const open = useSyncExternalStore(
      (cb) => vault.onLock(cb),
      () => vault.isUnlocked(),
    );
    return open ? <p>Ioana Pop</p> : null;
  }
  render(<Private />);
  expect(screen.getByText('Ioana Pop')).toBeVisible();
  await act(() => vault.lock());
  expect(screen.queryByText('Ioana Pop')).toBeNull();
  await wipeLocal();
  post.mockRestore();
});

it('logout wipes IndexedDB records, meta and device tables', async () => {
  const keys = await createAccountKeys('test-password-1234');
  await vault.unlock({ userId: keys.userId, dekRaw: keys.dekRaw });
  await setPin('1234');
  useEntities.getState().put('profile', PROFILE_ID, { therapistName: 'Ioana Pop' });
  await saveQueue.flush();
  await localDb.records.update(PROFILE_ID, { dirty: 0 });
  expect(await localDb.records.count()).toBe(1);
  expect(await localDb.meta.count()).toBeGreaterThan(0);
  expect(await localDb.device.count()).toBe(1);

  vi.spyOn(api, 'post').mockResolvedValue(undefined);
  markHadAccount();
  useSession.setState({ route: '/biblioteca' });
  const credentialsAtSignIn: Promise<number>[] = [];
  const unsubscribe = useSession.subscribe((state) => {
    if (state.route === '/autentificare') credentialsAtSignIn.push(localDb.device.count());
  });
  await logout();
  unsubscribe();
  expect(await Promise.all(credentialsAtSignIn)).toEqual([0]);

  expect(vault.isUnlocked()).toBe(false);
  expect(useSession.getState().route).toBe('/autentificare');
  expect(hadAccountHere()).toBe(true);
  expect(await localDb.records.count()).toBe(0);
  expect(await localDb.meta.count()).toBe(0);
  expect(await localDb.device.count()).toBe(0);

  // Without a server response we cannot clear a persistent HttpOnly cookie.
  // Lock the vault immediately and allow the user to retry once online.
  await vault.unlock({ userId: keys.userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await setPin('1234');
  vi.spyOn(api, 'post').mockRejectedValueOnce(new NetworkError());
  await logout();
  expect(vault.isUnlocked()).toBe(false);
  expect(useSession.getState().route).toBe('/deblocare');
  expect(await localDb.records.count()).toBe(0);
  expect(await localDb.device.count()).toBe(1);
});

it('never persists plaintext email in localDb.meta after unlock', async () => {
  const keys = await createAccountKeys('test-password-1234');
  const me: MeResponse = {
    userId: keys.userId,
    kdfSalt: b64u.encode(keys.kdfSalt),
    kdfParams: keys.kdfParams,
    email: 'terapeut@example.org',
    stage: 'full',
    emailVerified: true,
    totpEnabled: true,
    recoverySet: true,
    pendingTotpReset: null,
    termsVersion: LEGAL_VERSION,
  };
  vi.spyOn(api, 'post').mockResolvedValue({
    userId: keys.userId,
    wrappedDekPassword: keys.wrappedDekPassword,
  });
  await unlockPassword(me, 'test-password-1234');
  expect(await localDb.meta.get('email')).toBeUndefined();
});

it('routes locked full-stage onboarding user to password unlock first and resumes kit/pin after unlock', async () => {
  const keys = await createAccountKeys('test-password-1234');
  const meIncomplete: MeResponse = {
    userId: keys.userId,
    kdfSalt: b64u.encode(keys.kdfSalt),
    kdfParams: keys.kdfParams,
    email: 'onboarding@example.org',
    stage: 'full',
    emailVerified: true,
    totpEnabled: true,
    recoverySet: false,
    pendingTotpReset: null,
    termsVersion: LEGAL_VERSION,
  };
  expect(
    decideRoute({
      online: true,
      me: meIncomplete,
      local: { userId: keys.userId, hasPin: false },
    }),
  ).toBe('/deblocare?mod=parola');

  vi.spyOn(api, 'get').mockResolvedValue(meIncomplete);
  vi.spyOn(api, 'post').mockResolvedValue({
    userId: keys.userId,
    wrappedDekPassword: keys.wrappedDekPassword,
  });

  await advance();
  expect(useSession.getState().route).toBe('/deblocare?mod=parola');

  await unlockPassword(meIncomplete, 'test-password-1234');
  await advance(true);
  expect(useSession.getState().route).toBe('/inregistrare/kit-recuperare');

  // If vault locks while on KitStep, route returns to password unlock (not PIN pad)
  await act(() => vault.lock());
  expect(useSession.getState().route).toBe('/deblocare?mod=parola');
});

it('honors backupPending and kitPending checkpoints in decideRoute and boot', async () => {
  expect(
    decideRoute({
      online: true,
      me: full,
      local: { userId: 'u1', hasPin: false, backupPending: true },
    }),
  ).toBe('/inregistrare/coduri');
  expect(
    decideRoute({
      online: true,
      me: full,
      local: { userId: 'u1', hasPin: true, unlocked: true, kitPending: true },
    }),
  ).toBe('/inregistrare/kit-recuperare');

  const userId = crypto.randomUUID();
  const me: MeResponse = {
    userId,
    email: 'a@example.org',
    stage: 'full',
    emailVerified: true,
    totpEnabled: true,
    recoverySet: false,
    kdfSalt: b64u.encode(new Uint8Array(16)),
    kdfParams: KDF_DEFAULT,
    pendingTotpReset: null,
    termsVersion: LEGAL_VERSION,
  };
  await localDb.meta.put({ key: checkpoint('backup', userId), value: 1 });
  vi.spyOn(api, 'get').mockResolvedValue(me);
  await boot();
  expect(useSession.getState().route).toBe('/inregistrare/coduri');

  // enter() enforces kit-pending checkpoint after unlock
  await localDb.meta.delete(checkpoint('backup', userId));
  await localDb.meta.put({ key: checkpoint('kit', userId), value: 1 });
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await enter();
  expect(useSession.getState().route).toBe('/inregistrare/kit-recuperare');
});

it('marks the device as having had an account after a PIN unlock', async () => {
  // PIN unlock calls vault.unlock directly (local/pin.ts), never openVault.
  const userId = crypto.randomUUID();
  await localDb.meta.put({ key: checkpoint('kit', userId), value: 1 });
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  expect(hadAccountHere()).toBe(false);
  await enter();
  expect(hadAccountHere()).toBe(true);
});

it('refreshes me on online reconnect after offline PIN unlock and renders PendingTotpResetBanner', async () => {
  const userId = crypto.randomUUID();
  const effectiveAt = '2026-12-20T08:30:00Z';
  const meWithReset: MeResponse = {
    userId,
    email: 'a@example.org',
    stage: 'full',
    emailVerified: true,
    totpEnabled: true,
    recoverySet: true,
    kdfSalt: b64u.encode(new Uint8Array(16)),
    kdfParams: KDF_DEFAULT,
    pendingTotpReset: { effectiveAt },
    termsVersion: LEGAL_VERSION,
  };
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useSession.setState({ me: null, route: '/setari/profil', epoch: vault.epoch });
  vi.spyOn(api, 'get').mockResolvedValue(meWithReset);

  render(
    <MemoryRouter initialEntries={['/setari/profil']}>
      <Routes>
        <Route element={<AuthGate />}>
          <Route path="/setari/profil" element={<PendingTotpResetBanner />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );

  expect(screen.queryByText(/20\.12\.2026, 10:30/)).toBeNull();
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  expect(await screen.findByText(/20\.12\.2026, 10:30/)).toBeVisible();
  await waitFor(() => expect(useSession.getState().me?.pendingTotpReset).not.toBeNull());
});

it('lands on /astazi after unlock and allows Stage 2 workspace routes in AuthGate', async () => {
  expect(
    decideRoute({
      online: true,
      me: full,
      local: { userId: 'u1', hasPin: true, unlocked: true },
    }),
  ).toBe('/astazi');

  const userId = crypto.randomUUID();
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useSession.setState({ me: null, route: '/astazi', epoch: vault.epoch });

  const cases = [
    ['/astazi', 'ok-astazi'],
    ['/biblioteca', 'ok-biblioteca'],
    ['/biblioteca/c1', 'ok-biblioteca-dosar'],
    ['/dosare/c1', 'ok-dosar'],
    ['/protocoale/s1', 'ok-protocol'],
    ['/calendar', 'ok-calendar'],
    ['/rapoarte', 'ok-rapoarte'],
    ['/rapoarte/financiar', 'ok-rapoarte-financiar'],
    ['/financiar', 'ok-financiar'],
    ['/setari/profil', 'ok-profil'],
  ] as const;

  for (const [path, expected] of cases) {
    const view = render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AuthGate />}>
            <Route path="/astazi" element={<p>ok-astazi</p>} />
            <Route path="/biblioteca" element={<p>ok-biblioteca</p>} />
            <Route path="/biblioteca/:clientId" element={<p>ok-biblioteca-dosar</p>} />
            <Route path="/dosare/:clientId" element={<p>ok-dosar</p>} />
            <Route path="/protocoale/:sessionId" element={<p>ok-protocol</p>} />
            <Route path="/calendar" element={<p>ok-calendar</p>} />
            <Route path="/rapoarte" element={<p>ok-rapoarte</p>} />
            <Route path="/rapoarte/financiar" element={<p>ok-rapoarte-financiar</p>} />
            <Route path="/financiar" element={<p>ok-financiar</p>} />
            <Route path="/setari/profil" element={<p>ok-profil</p>} />
            <Route path="/deblocare" element={<p>locked</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(expected)).toBeVisible();
    expect(screen.queryByText('locked')).toBeNull();
    view.unmount();
  }
});

it('redirects locked vault away from workspace routes to /deblocare', async () => {
  await vault.lock();
  useSession.setState({ me: null, route: '/astazi', epoch: vault.epoch });

  for (const path of [
    '/astazi',
    '/biblioteca',
    '/dosare/c1',
    '/protocoale/s1',
    '/calendar',
    '/rapoarte',
    '/rapoarte/financiar',
    '/financiar',
  ]) {
    const view = render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AuthGate />}>
            <Route path="/astazi" element={<p>ok-astazi</p>} />
            <Route path="/biblioteca" element={<p>ok-biblioteca</p>} />
            <Route path="/dosare/:clientId" element={<p>ok-dosar</p>} />
            <Route path="/protocoale/:sessionId" element={<p>ok-protocol</p>} />
            <Route path="/calendar" element={<p>ok-calendar</p>} />
            <Route path="/rapoarte" element={<p>ok-rapoarte</p>} />
            <Route path="/rapoarte/financiar" element={<p>ok-rapoarte-financiar</p>} />
            <Route path="/financiar" element={<p>ok-financiar</p>} />
            <Route path="/deblocare" element={<p>locked</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText('locked')).toBeVisible();
    expect(screen.queryByText('ok-astazi')).toBeNull();
    expect(screen.queryByText('ok-biblioteca')).toBeNull();
    expect(screen.queryByText('ok-dosar')).toBeNull();
    expect(screen.queryByText('ok-protocol')).toBeNull();
    expect(screen.queryByText('ok-calendar')).toBeNull();
    expect(screen.queryByText('ok-rapoarte')).toBeNull();
    expect(screen.queryByText('ok-rapoarte-financiar')).toBeNull();
    expect(screen.queryByText('ok-financiar')).toBeNull();
    view.unmount();
  }
});

it('redirects /financiar to /rapoarte/financiar and renders /rapoarte placeholder inside WorkspaceShell', async () => {
  const userId = crypto.randomUUID();
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useSession.setState({ me: null, route: '/astazi', epoch: vault.epoch });

  const routerFin = createMemoryRouter(routes, { initialEntries: ['/financiar'] });
  const viewFin = render(<RouterProvider router={routerFin} />);
  await waitFor(() => expect(routerFin.state.location.pathname).toBe('/rapoarte/financiar'));
  expect(document.querySelector('[style]')).toBeNull();
  viewFin.unmount();

  const routerRep = createMemoryRouter(routes, { initialEntries: ['/rapoarte'] });
  const viewRep = render(<RouterProvider router={routerRep} />);
  expect(await screen.findByRole('heading', { name: 'Rapoarte' })).toBeVisible();
  expect(document.querySelector('[style]')).toBeNull();
  viewRep.unmount();
});

it.each(['dirty', 'userId', 'deviceId'])(
  'protects the replica if %s changes during logout',
  async (key) => {
    const dekRaw = crypto.getRandomValues(new Uint8Array(32));
    await vault.unlock({ userId: 'owner', dekRaw });
    useEntities.getState().put('profile', PROFILE_ID, { therapistName: 'Local' });
    await saveQueue.flush();
    await localDb.records.update(PROFILE_ID, { dirty: 0 });
    vi.spyOn(api, 'post').mockImplementation(async () => {
      if (key === 'dirty') await localDb.records.update(PROFILE_ID, { dirty: 1 });
      else await localDb.meta.put({ key, value: 'changed' });
      return undefined;
    });
    if (key === 'dirty') await expect(logout()).rejects.toThrow();
    else await logout();
    expect(vault.isUnlocked()).toBe(false);
    expect(useSession.getState().route).toBe('/autentificare');
    expect(await localDb.records.count()).toBe(1);
    if (key === 'dirty') {
      await vault.unlock({ userId: 'owner', dekRaw });
      const row = await localDb.records.get(PROFILE_ID);
      expect(row?.dirty).toBe(1);
      if (!row?.env) throw Error('missing profile');
      expect(await vault.decrypt(PROFILE_ID, row.env)).toMatchObject({
        data: { therapistName: 'Local' },
      });
    } else expect((await localDb.meta.get(key))?.value).toBe('changed');
  },
);

it('clears typed credentials on /autentificare and /deblocare when the idle lock fires', async () => {
  const { LoginScreen } = await import('./LoginScreen');
  const { UnlockScreen } = await import('./UnlockScreen');
  const { fireEvent } = await import('@testing-library/react');
  const { IDLE_EVENT } = await import('../../lock/idle');
  const { t } = await import('../../text/ro');
  useSession.setState({ route: '/deblocare?mod=parola' });
  render(
    <MemoryRouter>
      <LoginScreen />
      <UnlockScreen />
    </MemoryRouter>,
  );
  const fields = screen.getAllByLabelText(t.auth.passwordLabel);
  expect(fields).toHaveLength(2);
  for (const f of fields) fireEvent.change(f, { target: { value: 'secret-password-1' } });
  fireEvent.change(screen.getByLabelText(t.auth.emailLabel), { target: { value: 'a@b.ro' } });
  act(() => {
    window.dispatchEvent(new Event(IDLE_EVENT));
  });
  for (const f of screen.getAllByLabelText(t.auth.passwordLabel)) expect(f).toHaveValue('');
  expect(screen.getByLabelText(t.auth.emailLabel)).toHaveValue('');
});

it('marks the device when a vault opens', async () => {
  const keys = await createAccountKeys('test-password-1234');
  expect(hadAccountHere()).toBe(false);
  await openVault(keys.userId, 'a@example.org', keys.dekRaw.slice());
  expect(hadAccountHere()).toBe(true);
});

it('boot sends a brand-new device to the landing page', async () => {
  vi.spyOn(api, 'get').mockRejectedValue(new ApiError(401, 'unauthorized'));
  await boot();
  expect(useSession.getState().route).toBe('/bun-venit');

  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  await boot();
  expect(useSession.getState().route).toBe('/bun-venit');
});

it('lets a landing visitor open register, login and recovery but not the workspace', async () => {
  for (const path of ['/inregistrare', '/autentificare', '/recuperare', '/2fa-pierdut']) {
    useSession.setState({ me: null, route: '/bun-venit', epoch: vault.epoch });
    // Second entry: reached by navigating inside the app (e.g. "Am deja cont" on the landing).
    const router = createMemoryRouter(routes, {
      initialEntries: ['/bun-venit', path],
      initialIndex: 1,
    });
    const view = render(<RouterProvider router={router} />);
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
    view.unmount();
  }
  useSession.setState({ me: null, route: '/bun-venit', epoch: vault.epoch });
  const router = createMemoryRouter(routes, { initialEntries: ['/biblioteca/x'] });
  const view = render(<RouterProvider router={router} />);
  await waitFor(() => expect(router.state.location.pathname).toBe('/bun-venit'));
  view.unmount();
});

it('a fresh load of the sign-in page on a device without an account shows the landing', async () => {
  // An old tab or a remembered address opens /autentificare directly, with no in-app history.
  useSession.setState({ me: null, route: '/bun-venit', epoch: vault.epoch });
  const router = createMemoryRouter(routes, { initialEntries: ['/autentificare'] });
  const view = render(<RouterProvider router={router} />);
  await waitFor(() => expect(router.state.location.pathname).toBe('/bun-venit'));
  view.unmount();
});

it('a late sign-out signal after logout leaves the login form alone', async () => {
  // A request still in flight when the vault locked ends as a synthetic 401 and fires
  // tf-unauthorized; with the vault already locked there is nothing left to sign out.
  markHadAccount();
  vi.spyOn(api, 'get').mockRejectedValue(new ApiError(401, 'unauthorized'));
  useSession.setState({ me: null, route: '/autentificare', epoch: vault.epoch });
  const router = createMemoryRouter(routes, { initialEntries: ['/autentificare'] });
  const view = render(<RouterProvider router={router} />);
  const email = await screen.findByLabelText('Adresă de email');
  fireEvent.change(email, { target: { value: 'a@example.org' } });
  act(() => {
    window.dispatchEvent(new Event('tf-unauthorized'));
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(screen.getByLabelText('Adresă de email')).toHaveValue('a@example.org');
  view.unmount();
});

it('the sign-in screen shows how to reach the developer', async () => {
  useSession.setState({ me: null, route: '/autentificare', epoch: vault.epoch });
  const router = createMemoryRouter(routes, { initialEntries: ['/autentificare'] });
  const view = render(<RouterProvider router={router} />);
  expect(await screen.findByRole('link', { name: 'petcuiulian@icloud.com' })).toHaveAttribute(
    'href',
    'mailto:petcuiulian@icloud.com',
  );
  expect(screen.getByRole('link', { name: '+40 747 102 040' })).toHaveAttribute(
    'href',
    'tel:+40747102040',
  );
  view.unmount();
});

it('the sign-in screen links to the legal documents', async () => {
  useSession.setState({ me: null, route: '/autentificare', epoch: vault.epoch });
  const router = createMemoryRouter(routes, { initialEntries: ['/autentificare'] });
  const view = render(<RouterProvider router={router} />);
  expect(await screen.findByRole('link', { name: 'Termeni și condiții' })).toHaveAttribute(
    'href',
    '/termeni',
  );
  expect(screen.getByRole('link', { name: 'Politica de confidențialitate' })).toHaveAttribute(
    'href',
    '/confidentialitate',
  );
  expect(screen.getByRole('link', { name: 'Acordul de prelucrare a datelor' })).toHaveAttribute(
    'href',
    '/acord-prelucrare',
  );
  view.unmount();
});

it('login offers a link to the landing page', async () => {
  useSession.setState({ me: null, route: '/autentificare', epoch: vault.epoch });
  const router = createMemoryRouter(routes, { initialEntries: ['/autentificare'] });
  const view = render(<RouterProvider router={router} />);
  const link = await screen.findByRole('link', { name: 'Ce este Terafolio?' });
  expect(link).toHaveAttribute('href', '/bun-venit');
  view.unmount();
});
