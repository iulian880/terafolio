import 'fake-indexeddb/auto';
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { nextOnboardingStep } from './onboarding-flow';
import { BackupCodesScreen } from './BackupCodesScreen';
import { RecoveryKitScreen } from './RecoveryKitScreen';
import { MemoryRouter } from 'react-router';
import { vault } from '../../local/vault';
import { useSession } from '../auth/auth-state';
import { t } from '../../text/ro';
import { KitStep } from './KitStep';
import { SetPinScreen } from './SetPinScreen';
vi.mock('../../lib/download', () => ({ downloadBlob: vi.fn() }));
vi.mock('../../pdf/recovery-kit-pdf', () => ({ buildRecoveryKitPdf: async () => new Blob() }));
it('walks through onboarding in order', () => {
  const me = { emailVerified: false, totpEnabled: false, recoverySet: false };
  expect(nextOnboardingStep(me, false)).toBe('/inregistrare/verificare');
  me.emailVerified = true;
  expect(nextOnboardingStep(me, false)).toBe('/inregistrare/2fa');
  me.totpEnabled = true;
  expect(nextOnboardingStep(me, false)).toBe('/inregistrare/kit-recuperare');
  me.recoverySet = true;
  expect(nextOnboardingStep(me, false)).toBe('/inregistrare/pin');
  expect(nextOnboardingStep(me, true)).toBeNull();
});
it.each([false, true])('keeps four steps when two-factor is %s', async (totpEnabled) => {
  await vault.unlock({
    userId: 'steps-test',
    dekRaw: crypto.getRandomValues(new Uint8Array(32)),
  });
  useSession.setState({
    me: { email: 'a@b.ro', totpEnabled } as ReturnType<typeof useSession.getState>['me'],
  });
  const kit = render(<KitStep />, { wrapper: MemoryRouter });
  expect(screen.getByText('Pasul 3 din 4')).toBeVisible();
  kit.unmount();
  render(<SetPinScreen />, { wrapper: MemoryRouter });
  expect(screen.getByText('Pasul 4 din 4')).toBeVisible();
  useSession.setState({ me: null });
  await vault.lock();
});
it('requires backup confirmation', async () => {
  render(<BackupCodesScreen codes={['AB123-45678']} onDone={vi.fn()} />);
  const go = screen.getByRole('button', { name: t.common.continue });
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: t.access.backupFile }));
  expect(go).toBeEnabled();
});
it.each([
  [true, t.access.kitSent],
  [false, t.access.kitNotSent],
])('says where the code went when emailed is %s', (emailed, text) => {
  render(
    <RecoveryKitScreen display="ABCD-1234" email="a@b.ro" emailed={emailed} onDone={vi.fn()} />,
  );
  expect(screen.getByText(text)).toBeVisible();
});
it('requires a new kit download and explicit confirmation', async () => {
  render(<RecoveryKitScreen display="ABCD-1234" email="a@b.ro" emailed={false} onDone={vi.fn()} />);
  const go = screen.getByRole('button', { name: t.common.continue });
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: /PDF/ }));
  expect(go).toBeEnabled();
});
