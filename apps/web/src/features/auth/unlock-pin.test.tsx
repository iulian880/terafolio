import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { localDb, wipeLocal } from '../../local/db';
import { setPin } from '../../local/pin';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { useSession } from './auth-state';
import { UnlockScreen } from './UnlockScreen';

const dots = () => ({
  all: document.querySelectorAll('.pin-dot').length,
  filled: document.querySelectorAll('.pin-dot.is-filled').length,
});
const press = (digits: string) => {
  for (const name of digits) fireEvent.click(screen.getByRole('button', { name }));
};
const ok = () => screen.getByRole('button', { name: t.lock.okLabel });

async function lockScreen() {
  render(
    <MemoryRouter>
      <UnlockScreen />
    </MemoryRouter>,
  );
  await screen.findByLabelText(t.lock.pinLabel);
}

beforeEach(async () => {
  await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  useSession.setState({ route: '/deblocare', me: null });
});
afterEach(async () => {
  cleanup();
  await vault.lock();
  await wipeLocal();
  useSession.setState({ route: '', me: null, engine: undefined });
});

it.each(['1234', '124678', '123456789012'])(
  'draws one dot for each digit of the PIN %s and opens only with all of them',
  async (pin) => {
    await setPin(pin);
    await vault.lock();
    await lockScreen();
    expect(dots()).toEqual({ all: pin.length, filled: 0 });
    press(pin.slice(0, -1));
    expect(dots()).toEqual({ all: pin.length, filled: pin.length - 1 });
    // Said to screen readers too, which do not see the dots.
    expect(screen.getByText(`${pin.length - 1} din ${pin.length} cifre introduse`)).toBeVisible();
    expect(ok()).toBeDisabled();
    // Enter on the keyboard does not send it either.
    fireEvent.submit(screen.getByLabelText(t.lock.pinLabel));
    expect((await localDb.device.get('pin'))?.failures).toBe(0);
    press(pin.slice(-1));
    // One key too many changes nothing.
    press('7');
    expect(dots()).toEqual({ all: pin.length, filled: pin.length });
    fireEvent.click(ok());
    await waitFor(() => expect(vault.isUnlocked()).toBe(true));
  },
);
it('takes a pasted PIN with spaces', async () => {
  await setPin('124678');
  await vault.lock();
  await lockScreen();
  const input = screen.getByLabelText(t.lock.pinLabel);
  // The browser cuts what is pasted at this length, spaces included.
  expect(input).not.toHaveAttribute('maxlength');
  fireEvent.change(input, { target: { value: '124 678' } });
  fireEvent.click(ok());
  await waitFor(() => expect(vault.isUnlocked()).toBe(true));
});
it('starts from the shortest PIN while the length is not known yet, and grows with the digits', async () => {
  await setPin('124678');
  await localDb.device.update('pin', { digits: undefined });
  await vault.lock();
  await lockScreen();
  expect(dots()).toEqual({ all: 4, filled: 0 });
  press('12467');
  expect(dots()).toEqual({ all: 5, filled: 5 });
  press('8');
  fireEvent.click(ok());
  await waitFor(() => expect(vault.isUnlocked()).toBe(true));
});
it('follows a PIN of another length set in another tab while the screen waits', async () => {
  await setPin('124678');
  await vault.lock();
  await lockScreen();
  press('12467');
  expect(dots()).toEqual({ all: 6, filled: 5 });
  await vault.unlock({ userId: 'ana', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  await setPin('1234');
  await vault.lock();
  await waitFor(() => expect(dots()).toEqual({ all: 4, filled: 4 }));
  // What was typed for the old PIN counts as a wrong try, then the new one opens.
  fireEvent.click(ok());
  expect(await screen.findByRole('alert')).toHaveTextContent('PIN incorect');
  expect(dots()).toEqual({ all: 4, filled: 0 });
  press('1234');
  fireEvent.click(ok());
  await waitFor(() => expect(vault.isUnlocked()).toBe(true));
});
