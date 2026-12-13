import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { nextOnboardingStep } from './onboarding-flow';
import { BackupCodesScreen } from './BackupCodesScreen';
import { RecoveryKitScreen } from './RecoveryKitScreen';
import { t } from '../../text/ro';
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
it('requires backup confirmation', async () => {
  render(<BackupCodesScreen codes={['AB123-45678']} onDone={vi.fn()} />);
  const go = screen.getByRole('button', { name: t.common.continue });
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: t.access.backupFile }));
  expect(go).toBeEnabled();
});
it('requires a new kit download and explicit confirmation', async () => {
  render(<RecoveryKitScreen display="ABCD-1234" email="a@b.ro" onDone={vi.fn()} />);
  const go = screen.getByRole('button', { name: t.common.continue });
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  expect(go).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: /PDF/ }));
  expect(go).toBeEnabled();
});
