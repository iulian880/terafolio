import 'fake-indexeddb/auto';
import { CLIENT_DEFAULTS, uuid7 } from '@dc/shared';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useParams } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { localDb, wipeLocal } from '../../local/db';
import { selectClient, selectSessionsForClient, useEntities } from '../../local/entities';
import { createSessionRecord } from '../../local/numbering';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { DossierScreen } from './DossierScreen';

const id = uuid7();
const data = {
  ...CLIENT_DEFAULTS,
  number: 1,
  numberProvisional: false,
  code: 'AM',
  startDate: '2026-03-01',
  fee: 200,
};
const fields = t.dossier.fields;
function Protocol() {
  return <output aria-label="Protocol">{useParams().sessionId}</output>;
}
function open() {
  render(
    <MemoryRouter initialEntries={['/biblioteca/' + id]}>
      <ToastRegion />
      <Routes>
        <Route path="/biblioteca/:clientId" element={<DossierScreen />} />
        <Route path="/biblioteca" element={<h1>Bibliotecă</h1>} />
        <Route path="/protocoale/:sessionId" element={<Protocol />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}
function edit(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
beforeEach(async () => {
  await vault.unlock({
    userId: 'dossier-test',
    dekRaw: crypto.getRandomValues(new Uint8Array(32)),
  });
  useEntities.getState().create('client', id, data);
  vi.spyOn(api, 'post').mockResolvedValue({ value: 1 });
});
afterEach(async () => {
  vi.restoreAllMocks();
  clearToasts();
  await vault.lock();
  await wipeLocal();
});
it('persists pin, general details and all plan fields encrypted across tab changes', async () => {
  await createSessionRecord(id);
  const user = open();
  expect(screen.getByRole('heading', { name: 'Dosar #001 · AM' })).toBeVisible();
  expect(screen.getByText('1 ședință')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Marchează' }));
  expect(selectClient(useEntities.getState(), id)?.data.pinned).toBe(true);
  edit(fields.code, ' br ');
  edit(fields.status, 'pauza');
  edit(fields.age, '31');
  edit(fields.startDate, '2026-04-04');
  edit(fields.fee, '300');
  edit(fields.frequency, 'lunar');
  edit(fields.reason, 'Motiv privat');
  edit(fields.notes, 'Note private');
  expect(document.querySelector('[style]')).toBeNull();
  const tab = screen.getByRole('tab', { name: 'Date generale' });
  tab.focus();
  await user.keyboard('{ArrowLeft}');
  expect(screen.getByRole('tab', { name: 'Plan terapeutic' })).toHaveFocus();
  for (const label of Object.values(t.dossier.plan)) edit(label, label);
  await act(async () => saveQueue.flush());
  const row = await localDb.records.get(id);
  if (!row?.env) throw Error('Missing encrypted record');
  expect(JSON.stringify(row)).not.toContain('Motiv privat');
  expect(await vault.decrypt(id, row.env)).toMatchObject({
    data: {
      code: 'BR',
      pinned: true,
      status: 'pauza',
      age: 31,
      startDate: '2026-04-04',
      fee: 300,
      frequency: 'lunar',
      reason: 'Motiv privat',
      notes: 'Note private',
      planGoals: 'Obiective',
      planApproach: 'Abordare / intervenții',
      planEvolution: 'Evoluție',
      planFollowUp: 'De urmărit',
    },
  });
  expect(document.querySelector('[style]')).toBeNull();
});
it('blocks duplicate codes and reopening with an occupied code, and follows external edits', () => {
  useEntities
    .getState()
    .create('client', uuid7(), { ...data, number: 2, code: 'XX', status: 'pauza' });
  open();
  edit(fields.code, 'xx');
  expect(screen.getByText(t.library.codeDuplicateError)).toBeVisible();
  expect(selectClient(useEntities.getState(), id)?.data.code).toBe('AM');
  act(() => useEntities.getState().put('client', id, { fee: 320 }));
  expect(screen.getByLabelText(fields.fee)).toHaveValue('320');
  expect(screen.getByLabelText(fields.code)).toHaveValue('XX');
  edit(fields.status, 'incheiat');
  edit(fields.status, 'activ');
  expect(screen.getByText(t.library.codeDuplicateError)).toBeVisible();
  expect(selectClient(useEntities.getState(), id)?.data).toMatchObject({
    code: 'XX',
    status: 'incheiat',
  });
  edit(fields.code, '');
  expect(screen.getByText(t.library.codeInvalidError)).toBeVisible();
  expect(selectClient(useEntities.getState(), id)?.data.code).toBe('XX');
});
it('orders protocols by session number and previews the first nonempty answer', async () => {
  const first = await createSessionRecord(id, { date: '2026-01-02' });
  const second = await createSessionRecord(id);
  useEntities.getState().put('session', first, {
    status: 'finalizata',
    finalizedAt: 1,
    editedAfterFinalizeAt: 2,
    q2: 'a'.repeat(180),
    q3: 'ignored',
  });
  useEntities.getState().put('session', second, { protocolProvisional: true });
  const user = open();
  await user.click(screen.getByRole('tab', { name: 'Ședințe (2)' }));
  const links = within(screen.getByRole('tabpanel')).getAllByRole('link');
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '/protocoale/' + second,
    '/protocoale/' + first,
  ]);
  expect(links[0]).toHaveTextContent('Provizoriu');
  expect(links[0]).toHaveTextContent('În lucru');
  for (const label of [
    'Protocol 0001',
    '02.01.2026',
    'Finalizată',
    'Modificat după finalizare',
    'a'.repeat(139) + '…',
  ])
    expect(links[1]).toHaveTextContent(label);
});
it('creates one session and opens its protocol', async () => {
  const user = open();
  await user.dblClick(screen.getByRole('button', { name: t.dossier.newSession }));
  const sessions = selectSessionsForClient(useEntities.getState(), id);
  expect(sessions).toHaveLength(1);
  expect(screen.getByRole('status', { name: 'Protocol' })).toHaveTextContent(
    sessions[0]?.id ?? 'missing',
  );
  expect(api.post).toHaveBeenCalledTimes(1);
});
it('ignores a protocol reservation completed after locking', async () => {
  let release: () => void = () => {};
  vi.mocked(api.post).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve({ value: 2 });
      }),
  );
  const user = open();
  const button = screen.getByRole('button', { name: t.dossier.newSession });
  await user.dblClick(button);
  expect(button).toBeDisabled();
  expect(api.post).toHaveBeenCalledTimes(1);
  await act(async () => vault.lock());
  await act(async () => release());
  expect(screen.getByText('Dosarul nu a fost găsit')).toBeVisible();
  expect(screen.queryByLabelText('Protocol')).toBeNull();
  expect(screen.queryByText('Ședința nu a putut fi creată.')).toBeNull();
  expect(useEntities.getState().records.size).toBe(0);
});
it('respects optional ages 1–120 and nonnegative integer fees', () => {
  open();
  edit(fields.age, '120');
  edit(fields.age, '0');
  edit(fields.fee, '-10');
  expect(screen.getByText(t.library.ageRangeError)).toBeVisible();
  expect(screen.getByText(t.library.feeRangeError)).toBeVisible();
  expect(selectClient(useEntities.getState(), id)?.data).toMatchObject({ age: 120, fee: 200 });
  edit(fields.age, '');
  edit(fields.fee, '0');
  expect(selectClient(useEntities.getState(), id)?.data).toMatchObject({ age: null, fee: 0 });
});
it('requires the code and tombstones the dossier and sessions without releasing numbers', async () => {
  const ids = [id, await createSessionRecord(id), await createSessionRecord(id)];
  vi.mocked(api.post).mockClear();
  const user = open();
  await user.click(screen.getByRole('button', { name: t.dossier.deleteDossier }));
  const dialog = within(screen.getByRole('dialog'));
  const button = dialog.getByRole('button', { name: t.dossier.deleteConfirm });
  expect(button).toBeDisabled();
  await user.type(dialog.getByRole('textbox'), 'am');
  expect(button).toBeEnabled();
  expect(document.querySelector('[style]')).toBeNull();
  await user.click(button);
  expect(await screen.findByRole('heading', { name: 'Bibliotecă' })).toBeVisible();
  for (const key of ids) {
    expect(useEntities.getState().records.has(key)).toBe(false);
    expect((await localDb.records.get(key))?.deleted).toBeTruthy();
  }
  expect(api.post).not.toHaveBeenCalled();
});
it('warns when a session tombstone fails even if the client write succeeds', async () => {
  const sessionId = await createSessionRecord(id);
  await saveQueue.flush();
  vi.spyOn(localDb.records, 'put').mockImplementationOnce(() => {
    throw new Error('Storage unavailable');
  });
  const user = open();
  await user.click(screen.getByRole('button', { name: t.dossier.deleteDossier }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByRole('textbox'), 'AM');
  await user.click(dialog.getByRole('button', { name: t.dossier.deleteConfirm }));
  expect(await screen.findByRole('heading', { name: 'Bibliotecă' })).toBeVisible();
  expect(saveQueue.has(sessionId)).toBe(true);
  expect(saveQueue.has(id)).toBe(false);
  expect(screen.queryByText(t.dossier.deletedToast('#001 · AM'))).toBeNull();
  expect(screen.getByText(/Ștergerea este în așteptare/)).toBeVisible();
  await act(async () => saveQueue.flush());
  expect((await localDb.records.get(sessionId))?.deleted).toBeTruthy();
});
it('creates no draft after navigating back during a reservation', async () => {
  const response = Promise.withResolvers<{ value: number }>();
  vi.mocked(api.post).mockImplementationOnce(() => response.promise);
  const user = open();
  await user.click(screen.getByRole('button', { name: t.dossier.newSession }));
  expect(api.post).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('link', { name: t.dossier.backToLibrary }));
  await act(async () => response.resolve({ value: 2 }));
  expect(selectSessionsForClient(useEntities.getState(), id)).toHaveLength(0);
  expect(screen.getByText('Bibliotecă')).toBeVisible();
});
