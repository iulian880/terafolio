import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { saveQueue, useSaveStatus } from '../local/save-queue';
import { t } from '../text/ro';
import { clearToasts, ToastRegion } from '../ui';
import { UpdatePrompt } from './UpdatePrompt';

const updateServiceWorker = vi.fn<(reload?: boolean) => Promise<void>>();
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [true, vi.fn()],
    offlineReady: [false, vi.fn()],
    updateServiceWorker,
  }),
}));

afterEach(() => {
  cleanup();
  clearToasts();
  updateServiceWorker.mockReset();
  vi.restoreAllMocks();
  useSaveStatus.setState({ state: 'ok', pending: 0 });
});

it('holds updates back if a new save starts during the pre-update flush', async () => {
  vi.spyOn(saveQueue, 'flush').mockImplementation(async () => {
    useSaveStatus.setState({ pending: 1 });
  });
  render(<UpdatePrompt />);
  await userEvent.click(screen.getByRole('button', { name: t.access.update }));
  expect(screen.queryByRole('button', { name: t.access.update })).toBeNull();
  expect(updateServiceWorker).not.toHaveBeenCalled();
});
it('ignores a second press while an update is running', async () => {
  let release: () => void = () => {};
  const flush = vi
    .spyOn(saveQueue, 'flush')
    .mockImplementation(() => new Promise<void>((r) => (release = r)));
  updateServiceWorker.mockResolvedValue();
  render(<UpdatePrompt />);
  const button = screen.getByRole('button', { name: t.access.update });
  await userEvent.click(button);
  await userEvent.click(button);
  expect(flush).toHaveBeenCalledTimes(1);
  release();
  await vi.waitFor(() => expect(updateServiceWorker).toHaveBeenCalledTimes(1));
});

it('shows an error toast when the update fails and allows another try', async () => {
  vi.spyOn(saveQueue, 'flush').mockResolvedValue();
  updateServiceWorker.mockRejectedValueOnce(new Error('sw gone'));
  render(
    <>
      <UpdatePrompt />
      <ToastRegion />
    </>,
  );
  await userEvent.click(screen.getByRole('button', { name: t.access.update }));
  expect(await screen.findByText(t.access.updateFailed)).toBeVisible();
  updateServiceWorker.mockResolvedValueOnce();
  await userEvent.click(screen.getByRole('button', { name: t.access.update }));
  expect(updateServiceWorker).toHaveBeenCalledTimes(2);
});
