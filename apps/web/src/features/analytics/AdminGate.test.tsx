import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { getAdminAccess, verifyAdminAccess } from '../settings/account-api';
import { AdminGate } from './AdminGate';
import { t } from '../../text/ro';

vi.mock('../settings/account-api', () => ({ getAdminAccess: vi.fn(), verifyAdminAccess: vi.fn() }));
const panel = (required = true) =>
  render(
    <MemoryRouter>
      <AdminGate required={required}>Panou privat</AdminGate>
    </MemoryRouter>,
  );
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

it('preserves the default owner flow without extra challenges', () => {
  panel(false);
  expect(screen.getByText('Panou privat')).toBeVisible();
  expect(getAdminAccess).not.toHaveBeenCalled();
});

it('points an owner without 2FA to Security before mounting the dashboard', async () => {
  vi.mocked(getAdminAccess).mockResolvedValue({ status: 'enroll' });
  panel();
  expect(await screen.findByRole('link', { name: /Securitate/ })).toHaveAttribute(
    'href',
    '/setari/securitate',
  );
  expect(screen.queryByText('Panou privat')).toBeNull();
});

it('accepts a backup code and then unmounts the protected view at expiry', async () => {
  vi.mocked(getAdminAccess).mockResolvedValue({ status: 'verify' });
  vi.mocked(verifyAdminAccess).mockResolvedValue({ status: 'granted', validForMs: 900000 });
  panel();
  fireEvent.click(await screen.findByRole('button', { name: t.access.backup }));
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'AB123-CD456' } });
  vi.useFakeTimers();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Deschide statisticile' }));
  });
  expect(verifyAdminAccess).toHaveBeenCalledWith({ backupCode: 'AB123-CD456' });
  expect(screen.getByText('Panou privat')).toBeVisible();
  act(() => {
    vi.advanceTimersByTime(900000);
  });
  expect(screen.queryByText('Panou privat')).toBeNull();
  expect(screen.getByRole('button', { name: 'Deschide statisticile' })).toBeDisabled();
});
