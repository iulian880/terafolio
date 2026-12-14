import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, uuid7 } from '@dc/shared';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { wipeLocal } from '../../local/db';
import { selectSessionsForClient, useEntities } from '../../local/entities';
import { createSessionRecord } from '../../local/numbering';
import { vault } from '../../local/vault';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { ProtocolScreen } from '../protocol/ProtocolScreen';

const clientId = uuid7();
let id: string;
beforeEach(async () => {
  await vault.unlock({
    userId: 'command-test',
    dekRaw: crypto.getRandomValues(new Uint8Array(32)),
  });
  useEntities.getState().create('client', clientId, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AM',
    startDate: '2026-03-01',
    reason: 'Oboseală',
  });
  vi.spyOn(api, 'post').mockResolvedValueOnce({ value: 14 }).mockResolvedValue({ value: 15 });
  id = await createSessionRecord(clientId, { date: '2026-03-01' });
  useEntities.getState().put('session', id, { q1: 'Liniște' });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await vault.lock();
  await wipeLocal();
});
function open(path = '/biblioteca') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/biblioteca/:clientId?"
          element={
            <WorkspaceShell>
              <button>Start</button>
            </WorkspaceShell>
          }
        />
        <Route path="/protocoale/:sessionId" element={<ProtocolScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}
const input = () => screen.getByRole('combobox');
const shortcut = '{Control>}k{/Control}';
it('filters by label, reason, protocol, preview and action, then navigates with arrows', async () => {
  const user = open();
  await user.keyboard(shortcut);
  expect(input()).toHaveFocus();
  expect(document.querySelector('[style]')).toBeNull();
  for (const [query, label] of [
    ['#001', '#001 · AM'],
    ['oboseala', '#001 · AM'],
    ['0014', 'Protocol 0014'],
    ['liniste', 'Protocol 0014'],
    ['Blochează', t.command.actions.lockNow],
  ] as const) {
    await user.type(input(), query);
    expect(screen.getAllByRole('option')).toHaveLength(query === '#001' ? 2 : 1);
    expect(screen.getAllByRole('option')[0]).toHaveTextContent(label);
    await user.clear(input());
  }
  await user.type(input(), 'AM');
  expect(screen.getAllByRole('option')).toHaveLength(2);
  await user.keyboard('{ArrowDown}{Enter}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('0014')).toBeVisible();
});
it('restores focus on Escape, resets the query and closes on lock', async () => {
  const user = open();
  const start = screen.getByText('Start');
  start.focus();
  await user.keyboard('{Meta>}k{/Meta}');
  expect(input()).toHaveFocus();
  await user.keyboard('AM{Escape}');
  await waitFor(() => expect(start).toHaveFocus());
  await user.click(
    screen.getByRole('button', { name: t.command.trigger + ' ' + t.command.shortcutHint }),
  );
  expect(input()).toHaveValue('');
  await user.keyboard('AM');
  await act(async () => vault.lock());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByDisplayValue('AM')).toBeNull();
});
it('keeps the shortcut in Focus and dismisses only the palette on Escape', async () => {
  const user = open('/protocoale/' + id);
  await user.keyboard(shortcut + 'focus{Enter}');
  expect(screen.getByText(t.protocol.focusExit)).toBeVisible();
  await user.keyboard(shortcut);
  expect(input()).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.getByText(t.protocol.focusExit)).toBeVisible();
  await user.keyboard(shortcut + 'focus{Enter}');
  expect(screen.getByText(t.protocol.focusEnter)).toBeVisible();
});
it('creates a session for the active dossier', async () => {
  const user = open('/biblioteca/' + clientId);
  await user.keyboard(shortcut + 'sedinta{Enter}');
  expect(await screen.findByText('0015')).toBeVisible();
});
it('opens the existing client form by click and hides context actions in the library', async () => {
  const user = open();
  await user.keyboard(shortcut);
  expect(screen.queryByText(t.command.actions.focusEnter)).toBeNull();
  expect(screen.queryByText(t.command.actions.newSession)).toBeNull();
  await user.click(screen.getByRole('option', { name: t.command.actions.newClient }));
  expect(screen.getByRole('dialog', { name: t.library.newClientTitle })).toBeVisible();
});
it('discards the delayed reservation when leaving the active dossier', async () => {
  const response = Promise.withResolvers<{ value: number }>();
  vi.mocked(api.post)
    .mockClear()
    .mockImplementationOnce(() => response.promise);
  const user = open('/biblioteca/' + clientId);
  await user.keyboard(shortcut + 'sedinta{Enter}');
  expect(api.post).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('link', { name: t.command.actions.library }));
  await act(async () => response.resolve({ value: 15 }));
  expect(selectSessionsForClient(useEntities.getState(), clientId)).toHaveLength(1);
  expect(screen.getByText('Start')).toBeVisible();
});
