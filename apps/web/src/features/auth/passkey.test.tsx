import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { KDF_DEFAULT, LEGAL_VERSION, type MeResponse } from '@terafolio/shared';
import { vault } from '../../local/vault';
import { localDb, wipeLocal } from '../../local/db';
import { configurePasskey, unlockPasskey } from '../../local/passkey';
import { setPin } from '../../local/pin';
import { IDLE_EVENT } from '../../lock/idle';
import { t } from '../../text/ro';
import { useSession } from './auth-state';
import { DeviceUnlockSettings } from './DeviceUnlockSettings';
import { UnlockScreen } from './UnlockScreen';

const userId = crypto.randomUUID();
const me: MeResponse = {
  userId,
  email: 'demo@example.test',
  kdfParams: KDF_DEFAULT,
  kdfSalt: 'test',
  stage: 'full',
  emailVerified: true,
  totpEnabled: false,
  recoverySet: true,
  pendingTotpReset: null,
  termsVersion: LEGAL_VERSION,
};
const request = () => ({ signal: new AbortController().signal, isCurrent: () => true });
class DeviceCredential {
  static isUserVerifyingPlatformAuthenticatorAvailable = async () => true;
  rawId = new Uint8Array([1, 2, 3]).buffer;
  getClientExtensionResults() {
    return { prf: { enabled: true, results: { first: new Uint8Array(32).fill(7).buffer } } };
  }
}
const credentials = {
  get: vi.fn<(options: CredentialRequestOptions) => Promise<DeviceCredential>>(),
  create: vi.fn<(options: CredentialCreationOptions) => Promise<DeviceCredential>>(),
};

beforeEach(async () => {
  vi.stubGlobal('PublicKeyCredential', DeviceCredential);
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: credentials });
  credentials.get.mockResolvedValue(new DeviceCredential());
  credentials.create.mockResolvedValue(new DeviceCredential());
  await vault.unlock({ userId, dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await setPin('1234');
  useSession.setState({ route: '/biblioteca', me, epoch: vault.epoch });
});
afterEach(async () => {
  cleanup();
  await vault.lock();
  await wipeLocal();
  useSession.setState({ me: null, route: '' });
  Reflect.deleteProperty(navigator, 'credentials');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function enableAndLock() {
  expect(await configurePasskey('1234', true, request())).toEqual({ status: 'ok' });
  await vault.lock();
  credentials.get.mockClear();
}

it('opens only the configured local key and still removes device access on PIN change', async () => {
  const expected = await vault.dekProof();
  await enableAndLock();
  await unlockPasskey(userId, request());
  expect(await vault.dekProof()).toEqual(expected);
  expect(credentials.get).toHaveBeenCalledWith(
    expect.objectContaining({
      publicKey: expect.objectContaining({ userVerification: 'required' }),
    }),
  );
  await setPin('5678');
  await vault.lock();
  await expect(unlockPasskey(userId, request())).rejects.toThrow('unavailable');
  expect(credentials.get).toHaveBeenCalledOnce();
});

it('rechecks the local owner after the prompt and refuses a late result', async () => {
  await enableAndLock();
  credentials.get.mockImplementationOnce(async () => {
    await localDb.meta.put({ key: 'userId', value: 'other' });
    return new DeviceCredential();
  });
  await expect(unlockPasskey(userId, request())).rejects.toThrow('expired');
  expect(vault.isUnlocked()).toBe(false);
});

it.each(['idle', 'unmount', 'switch', 'password'])(
  'aborts a device prompt on %s and ignores a late credential',
  async (event) => {
    await enableAndLock();
    const late = Promise.withResolvers<DeviceCredential>();
    credentials.get.mockReturnValueOnce(late.promise);
    const unlock = vi.spyOn(vault, 'unlock');
    const view = render(
      <MemoryRouter>
        <UnlockScreen />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Deblochează cu dispozitivul' }));
    await waitFor(() => expect(credentials.get).toHaveBeenCalledOnce());
    const signal = credentials.get.mock.calls[0]?.[0].signal;
    expect(signal?.aborted).toBe(false);
    if (event === 'idle') fireEvent(window, new Event(IDLE_EVENT));
    if (event === 'unmount') view.unmount();
    if (event === 'switch')
      act(() => {
        useSession.setState({ me: { ...me, userId: 'other' } });
      });
    if (event === 'password')
      fireEvent.click(screen.getByRole('button', { name: t.lock.usePassword }));
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      late.resolve(new DeviceCredential());
      await late.promise;
    });
    expect(unlock).not.toHaveBeenCalled();
    expect(vault.isUnlocked()).toBe(false);
  },
);

it('cancels registration on lock without installing credentials or modifying the PIN', async () => {
  const delayed = Promise.withResolvers<DeviceCredential>();
  credentials.create.mockReturnValueOnce(delayed.promise);
  const before = await localDb.device.get('pin');
  render(<DeviceUnlockSettings />);
  const name = 'Activează cheia de acces';
  fireEvent.click(await screen.findByRole('button', { name }));
  const sheet = within(await screen.findByRole('dialog'));
  fireEvent.change(sheet.getByLabelText(t.security.currentPin), { target: { value: '1234' } });
  fireEvent.click(sheet.getByRole('button', { name }));
  await waitFor(() => expect(credentials.create).toHaveBeenCalledOnce());
  await act(() => vault.lock());
  expect(credentials.create.mock.calls[0]?.[0].signal?.aborted).toBe(true);
  await act(async () => {
    delayed.resolve(new DeviceCredential());
    await delayed.promise;
  });
  expect(credentials.get).not.toHaveBeenCalled();
  expect(await localDb.device.get('pin')).toEqual(before);
});
