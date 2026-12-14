import 'fake-indexeddb/auto';
import { it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ProfileScreen } from './ProfileScreen';
import { vault } from '../../local/vault';
import { localDb, wipeLocal } from '../../local/db';
import { useEntities, selectProfile } from '../../local/entities';
import { useSyncStatus } from '../../sync/status';
import { SyncIndicator } from '../../shell/SyncIndicator';
import { t } from '../../text/ro';
beforeEach(async () =>
  vault.unlock({ userId: 'profile', dekRaw: crypto.getRandomValues(new Uint8Array(32)) }),
);
afterEach(async () => {
  await vault.lock();
  await wipeLocal();
});
it('updates profile immediately and encrypts the saved row', async () => {
  render(<ProfileScreen />);
  fireEvent.change(screen.getByLabelText(t.settings.therapistName), {
    target: { value: 'Ioana Pop' },
  });
  expect(selectProfile(useEntities.getState()).therapistName).toBe('Ioana Pop');
  expect(await localDb.records.count()).toBe(0);
  await waitFor(async () => expect(await localDb.records.count()).toBe(1));
  expect(JSON.stringify(await localDb.records.toArray())).not.toContain('Ioana');
});
it('mirrors lock preference and applies the theme', async () => {
  render(<ProfileScreen />);
  fireEvent.click(screen.getByLabelText('1 minut'));
  fireEvent.click(screen.getByLabelText(t.settings.themeDark));
  expect(document.documentElement.dataset.theme).toBe('dark');
  await waitFor(async () => expect((await localDb.meta.get('autoLockMin'))?.value).toBe(1));
});
it('shows offline pending count', () => {
  useSyncStatus.setState({ state: 'offline', pending: 1 });
  render(<SyncIndicator />);
  expect(screen.getByText('Offline · 1 modificare în așteptare')).toBeVisible();
});

it('keeps actionable size guidance visible during retries', async () => {
  useSyncStatus.setState({ state: 'syncing', oversized: true });
  render(<SyncIndicator />);
  fireEvent.click(screen.getByRole('button', { name: t.sync.oversized }));
  expect(await screen.findByText(t.sync.oversizedHelp)).toBeVisible();
  useSyncStatus.setState(useSyncStatus.getInitialState(), true);
});
