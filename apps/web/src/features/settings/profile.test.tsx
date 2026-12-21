import 'fake-indexeddb/auto';
import { it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { PROFILE_DEFAULTS, ProfileDataSchema } from '@dc/shared';
import { ProfileScreen, usePreferences } from './ProfileScreen';
import { vault } from '../../local/vault';
import { localDb, wipeLocal } from '../../local/db';
import { useEntities, selectProfile, loadAll } from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { useSyncStatus } from '../../sync/status';
import { SyncIndicator } from '../../shell/SyncIndicator';
import { t } from '../../text/ro';
function ProfileWorkspace() {
  usePreferences();
  return <ProfileScreen />;
}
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
  render(<ProfileWorkspace />);
  fireEvent.click(screen.getByLabelText('1 minut'));
  fireEvent.click(screen.getByLabelText(t.settings.themeDark));
  expect(document.documentElement.dataset.theme).toBe('dark');
  await waitFor(async () => expect((await localDb.meta.get('autoLockMin'))?.value).toBe(1));
});
it('applies compact density to the workspace and persists it in the encrypted profile', async () => {
  render(<ProfileWorkspace />);
  expect(screen.getByRole('radio', { name: 'Confortabilă' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Compactă' }));
  expect(document.documentElement.dataset.density).toBe('compact');
  await act(async () => {
    await saveQueue.flush();
    useEntities.getState().reset();
    await loadAll();
  });
  expect(selectProfile(useEntities.getState()).density).toBe('compact');
  expect(JSON.stringify(await localDb.records.toArray())).not.toContain('compact');
});
it('keeps the original look for legacy profiles and stores independent choices encrypted', async () => {
  const legacy = ProfileDataSchema.parse(PROFILE_DEFAULTS);
  expect(legacy).not.toHaveProperty('palette');
  render(<ProfileWorkspace />);
  const root = document.documentElement;
  const palettes = screen.getByRole('group', { name: 'Paletă de culori' });
  const styles = screen.getByRole('group', { name: 'Stil vizual' });
  expect(within(palettes).getAllByRole('radio')).toHaveLength(8);
  expect(within(styles).getAllByRole('radio')).toHaveLength(3);
  expect(screen.getByLabelText('Pădure')).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Atelier' })).toBeChecked();
  fireEvent.click(screen.getByLabelText('Trandafir'));
  fireEvent.click(screen.getByRole('radio', { name: 'Petale' }));
  fireEvent.click(screen.getByLabelText('Întunecat'));
  expect(root.dataset).toMatchObject({ palette: 'rose', design: 'petals', theme: 'dark' });
  fireEvent.click(screen.getByLabelText('Lavandă'));
  expect(root.dataset).toMatchObject({ palette: 'lavender', design: 'petals', theme: 'dark' });
  await act(async () => {
    await saveQueue.flush();
    useEntities.getState().reset();
    await loadAll();
  });
  expect(selectProfile(useEntities.getState())).toMatchObject({
    palette: 'lavender',
    design: 'petals',
    theme: 'dark',
  });
  expect(JSON.stringify(await localDb.records.toArray())).not.toMatch(/lavender|petals/);
  fireEvent.click(screen.getByRole('button', { name: 'Aspect inițial' }));
  expect(root.dataset).toMatchObject({ palette: 'forest', design: 'atelier', theme: 'dark' });
  expect(screen.getByLabelText('Întunecat')).toBeChecked();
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
