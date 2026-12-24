import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, uuid7 } from '@terafolio/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { wipeLocal } from '../../local/db';
import { selectSession, selectClient, useEntities } from '../../local/entities';
import { createSessionRecord } from '../../local/numbering';
import { vault } from '../../local/vault';
import { t, fmtDateTime } from '../../text/ro';
import { clearToasts } from '../../ui';
import { DossierScreen } from '../dossier/DossierScreen';
import { ProtocolScreen } from '../protocol/ProtocolScreen';

const clientId = uuid7();
const c = t.conflicts;
const store = useEntities.getState;
const client = () => selectClient(store(), clientId);
const conflict = (field: string, value: unknown = 'Paralel') => ({
  field,
  value,
  detectedAt: 12345,
  hlc: vault.hlc.tick(),
});

beforeEach(async () => {
  await vault.unlock({
    userId: 'conflict-test',
    dekRaw: crypto.getRandomValues(new Uint8Array(32)),
  });
  store().create('client', clientId, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AM',
    startDate: '2026-03-01',
    planGoals: 'Curent',
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  clearToasts();
  await vault.lock();
  await wipeLocal();
});
async function compare(id = clientId) {
  render(
    <MemoryRouter initialEntries={['/' + id]}>
      <Routes>
        {id === clientId ? (
          <Route path="/:clientId" element={<DossierScreen />} />
        ) : (
          <Route path="/:sessionId" element={<ProtocolScreen />} />
        )}
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText(c.bannerTitle)).toBeVisible();
  const user = userEvent.setup();
  await user.click(screen.getByText(c.compareAction));
  return user;
}
it.each([
  [c.keepCurrent, 'Curent'],
  [c.takeParallel, 'Paralel'],
  [c.combineBoth, 'Curent\n\nParalel'],
] as const)('resolves plan text via %s', async (action, expected) => {
  const record = client();
  if (!record) throw Error();
  store().hydrate([{ ...record, conflicts: [conflict('planGoals')] }]);
  const user = await compare();
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText(c.fields.planGoals)).toBeVisible();
  expect(dialog.getByText(c.detectedAt(fmtDateTime(12345)))).toBeVisible();
  expect(dialog.getByText('Curent').tagName).toBe('DEL');
  expect(dialog.getByText('Paralel').tagName).toBe('INS');
  await user.click(dialog.getByText(action));
  expect(client()).toMatchObject({ data: { planGoals: expected }, conflicts: [] });
  expect(screen.queryByText(c.bannerTitle)).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});
it.each(['finalizata', 'in_lucru'] as const)(
  'shares one opening snapshot across protocol changes (%s)',
  async (status) => {
    vi.spyOn(api, 'post').mockResolvedValue({ value: 1 });
    const id = await createSessionRecord(clientId);
    const session = () => selectSession(store(), id);
    const record = session();
    if (!record) throw Error();
    store().hydrate([
      {
        ...record,
        data: { ...record.data, status, q1: 'A', q2: 'B', q3: 'C' },
        conflicts: [conflict('q1'), conflict('q2'), conflict('q3')],
      },
    ]);
    const user = await compare(id);
    const next = screen.getByRole('heading', { name: c.fields.q2 });
    await user.click(
      within(screen.getByRole('region', { name: c.fields.q1 })).getByText(c.keepCurrent),
    );
    expect(session()?.data).toMatchObject({ revisions: [], editedAfterFinalizeAt: null });
    expect(next).toHaveFocus();
    await user.click(
      within(screen.getByRole('region', { name: c.fields.q2 })).getByText(c.takeParallel),
    );
    await user.click(screen.getByText(c.combineBoth));
    expect(session()).toMatchObject({
      conflicts: [],
      data: {
        q1: 'A',
        q2: 'Paralel',
        q3: 'C\n\nParalel',
        revisions: status === 'finalizata' ? [{ q1: 'A', q2: 'B', q3: 'C' }] : [],
        editedAfterFinalizeAt: status === 'finalizata' ? expect.any(Number) : null,
      },
    });
  },
);
it('preserves oversized combinations and malformed conflicts in the UI and store', async () => {
  const record = client();
  if (!record) throw Error();
  const conflicts = [
    conflict('planGoals', 'x'.repeat(9994)),
    conflict('notes', 42),
    conflict('code'),
    conflict('q1'),
    conflict('notes', 'a'.repeat(20001)),
  ];
  const initial = { ...record, conflicts };
  store().hydrate([initial]);
  const user = await compare();
  expect(screen.getByText(c.combineBoth)).toBeDisabled();
  for (const entry of conflicts)
    store().resolveConflict(
      clientId,
      entry.field,
      entry.hlc,
      entry === conflicts[0] ? 'append_both' : 'take_conflict',
    );
  expect(client()).toBe(initial);
  await user.click(screen.getByText(c.takeParallel));
  expect(client()?.conflicts).toEqual(conflicts.slice(1));
});
