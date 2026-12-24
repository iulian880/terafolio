import 'fake-indexeddb/auto';
import { addDaysIso, CLIENT_DEFAULTS, uuid7 } from '@terafolio/shared';
import { act, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useParams } from 'react-router';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { api } from '../../api/client';
import * as downloadModule from '../../lib/download';
import { createAppointmentRecord } from '../../local/appointments';
import { localDb, wipeLocal } from '../../local/db';
import {
  selectAppointmentsForClient,
  selectClient,
  selectSessionsForClient,
  useEntities,
} from '../../local/entities';
import { createSessionRecord, todayIsoDate } from '../../local/numbering';
import { saveQueue } from '../../local/save-queue';
import { openMore } from '../../test-dossier';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { useInbox } from '../portal/inbox';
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
it('keeps edits recoverable in the encrypted note history, including manual snapshots and undo', async () => {
  const user = open();
  openMore('Date generale');
  edit(fields.notes, 'Prima notă');
  fireEvent.blur(screen.getByLabelText(fields.notes));
  edit(fields.notes, 'Altă notă');
  await user.click(screen.getByRole('button', { name: 'Istoric (1)' }));
  expect(screen.getByText('Prima notă')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Restaurează versiunea' }));
  expect(screen.getByLabelText(fields.notes)).toHaveValue('Prima notă');
  edit(fields.notes, 'Notă manuală');
  await user.click(screen.getByRole('button', { name: 'Păstrează versiunea' }));
  await act(async () => saveQueue.flush());
  const row = await localDb.records.get(id);
  if (!row?.env) throw Error('missing record');
  expect(JSON.stringify(row)).not.toContain('Altă notă');
  expect(await vault.decrypt(id, row.env)).toMatchObject({
    data: {
      notes: 'Notă manuală',
      noteHistory: expect.arrayContaining([
        expect.objectContaining({ text: 'Altă notă', source: 'restore' }),
        expect.objectContaining({ text: 'Notă manuală', source: 'manual' }),
      ]),
    },
  });
});
it.each([
  ['notes', 'Rezumat', 'Observații din dosar'],
  ['planGoals', 'Plan', t.dossier.plan.goals],
  ['reason', 'Mai multe', fields.reason],
] as const)('deschide secțiunea în care s-a găsit textul: %s', (field, tab, label) => {
  const text = 'Vrea să doarmă mai bine';
  useEntities.getState().put('client', id, { [field]: text });
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/biblioteca/' + id,
          state: { find: { field, start: 8, end: 15, length: text.length } },
        },
      ]}
    >
      <Routes>
        <Route path="/biblioteca/:clientId" element={<DossierScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent(tab);
  const mark = document.querySelector('mark');
  expect(mark).toHaveTextContent('doarmă');
  expect(screen.getByLabelText(label).parentElement).toContainElement(mark);
});
it('uită locul găsit când se trece la altă secțiune, iar tastatura rămâne pe file', async () => {
  const text = 'Vrea să doarmă mai bine';
  useEntities.getState().put('client', id, { planGoals: text });
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/biblioteca/' + id,
          state: { find: { field: 'planGoals', start: 8, end: 15, length: text.length } },
        },
      ]}
    >
      <Routes>
        <Route path="/biblioteca/:clientId" element={<DossierScreen />} />
      </Routes>
    </MemoryRouter>,
  );
  const user = userEvent.setup();
  expect(document.querySelector('mark')).not.toBeNull();
  await user.click(screen.getByRole('tab', { name: 'Rezumat' }));
  await user.keyboard('{ArrowRight}{ArrowRight}');
  const plan = screen.getByRole('tab', { selected: true });
  expect(plan).toHaveTextContent('Plan');
  expect(plan).toHaveFocus();
  expect(document.querySelector('mark')).toBeNull();
});
it('caută în ședințele unui client dintr-un tap, după numărul dosarului', async () => {
  for (let i = 0; i < 4; i++) await createSessionRecord(id);
  const asked: unknown[] = [];
  const listen = (event: Event) => asked.push(event instanceof CustomEvent && event.detail);
  window.addEventListener('tf-search', listen);
  const user = open();
  await user.click(screen.getByRole('tab', { name: /Ședințe/ }));
  await user.click(screen.getByRole('button', { name: 'Caută în ședințe' }));
  window.removeEventListener('tf-search', listen);
  expect(asked).toEqual(['#001 ']);
});
it('applies the individual color and shared section order and ignores swipes within fields', async () => {
  const user = open();
  openMore('Personalizează dosarul');
  await user.click(screen.getByRole('radio', { name: 'Salvie' }));
  await user.click(screen.getByRole('button', { name: 'Mută mai sus Plan terapeutic' }));
  await user.click(screen.getByRole('button', { name: 'Aplică' }));
  expect(selectClient(useEntities.getState(), id)?.data.folderColor).toBe('sage');
  expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
    'Rezumat',
    'Plan',
    'Ședințe',
    'Mai multe',
  ]);
  const swipe = (element: HTMLElement, start = 200) => {
    fireEvent.touchStart(element, { touches: [{ clientX: start, clientY: 100, identifier: 1 }] });
    fireEvent.touchEnd(element, { changedTouches: [{ clientX: 90, clientY: 104, identifier: 1 }] });
  };
  await user.click(screen.getByRole('tab', { name: 'Rezumat' }));
  swipe(screen.getByLabelText('Observații din dosar'));
  swipe(screen.getByRole('tablist'), 10);
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Rezumat');
  swipe(screen.getByRole('tablist'));
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Plan');
});
it('persists pin, general details and all plan fields encrypted across tab changes', async () => {
  await createSessionRecord(id);
  const user = open();
  expect(screen.getByRole('heading', { name: 'Dosar #001 · AM' })).toBeVisible();
  expect(screen.getByText('1 ședință')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Marchează' }));
  expect(selectClient(useEntities.getState(), id)?.data.pinned).toBe(true);
  openMore('Date generale');
  edit(fields.code, ' br ');
  edit(fields.status, 'pauza');
  edit(fields.age, '31');
  edit(fields.startDate, '2026-04-04');
  edit(fields.fee, '300');
  edit(fields.frequency, 'lunar');
  edit(fields.reason, 'Motiv privat');
  edit(fields.notes, 'Note private');
  expect(document.querySelector('[style]')).toBeNull();
  await user.click(screen.getByRole('button', { name: /^Înapoi la „Mai multe”/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Date generale' })).toHaveFocus());
  screen.getByRole('tab', { name: 'Mai multe' }).focus();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab', { name: 'Rezumat' })).toHaveFocus();
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab', { name: 'Ședințe (1)' })).toHaveFocus();
  await user.keyboard('{ArrowRight}');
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
  openMore('Date generale');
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
    'Modificat după finalizare',
    'a'.repeat(139) + '…',
  ])
    expect(links[1]).toHaveTextContent(label);
  // Only unfinished work is marked; a finished protocol is the normal case.
  expect(links[1]).not.toHaveTextContent('În lucru');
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
  openMore('Date generale');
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
it('permite încheierea și reactivarea dosarului fără a pierde ședințele sau programările', async () => {
  const sessionId = await createSessionRecord(id);
  const appointmentId = createAppointmentRecord({
    clientId: id,
    date: todayIsoDate(),
    startTime: '10:00',
  });
  const user = open();
  openMore(t.dossier.deleteDossier);
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Marchează ca încheiat' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(selectClient(useEntities.getState(), id)?.data.status).toBe('incheiat');
  expect(useEntities.getState().records.has(sessionId)).toBe(true);
  expect(useEntities.getState().records.has(appointmentId)).toBe(true);
  openMore('Date generale');
  await user.selectOptions(screen.getByLabelText(fields.status), 'activ');
  expect(selectClient(useEntities.getState(), id)?.data.status).toBe('activ');
});
it('requires the code and tombstones the dossier and sessions without releasing numbers', async () => {
  const ids = [id, await createSessionRecord(id), await createSessionRecord(id)];
  vi.mocked(api.post).mockClear();
  const user = open();
  openMore(t.dossier.deleteDossier);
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
  openMore(t.dossier.deleteDossier);
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByRole('textbox'), 'AM');
  await user.click(dialog.getByRole('button', { name: t.dossier.deleteConfirm }));
  expect(await screen.findByRole('heading', { name: 'Bibliotecă' })).toBeVisible();
  expect(saveQueue.has(sessionId)).toBe(true);
  expect(saveQueue.has(id)).toBe(false);
  expect(screen.queryByText(t.dossier.deletedToast)).toBeNull();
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

it('displays payment badges on session cards for paid, unpaid and pro bono sessions', async () => {
  const sPaidCard = await createSessionRecord(id, { date: '2026-04-01' });
  const sPaidNoMethod = await createSessionRecord(id, { date: '2026-04-02' });
  const sUnpaid = await createSessionRecord(id, { date: '2026-04-03' });
  const sProBono = await createSessionRecord(id, { date: '2026-04-04' });

  useEntities.getState().put('session', sPaidCard, {
    paymentStatus: 'platita',
    paymentAmount: 250,
    paymentMethod: 'card',
  });
  useEntities.getState().put('session', sPaidNoMethod, {
    paymentStatus: 'platita',
    paymentAmount: 250,
    paymentMethod: null,
  });
  useEntities.getState().put('session', sUnpaid, {
    paymentStatus: 'neplatita',
    paymentAmount: 200,
    paymentMethod: null,
  });
  useEntities.getState().put('session', sProBono, {
    paymentStatus: 'pro_bono',
    paymentAmount: 0,
    paymentMethod: null,
  });

  const user = open();
  await user.click(screen.getByRole('tab', { name: 'Ședințe (4)' }));
  const panel = screen.getByRole('tabpanel');

  expect(within(panel).getByText('Plătită · 250 RON · Card')).toHaveAttribute(
    'data-payment-status',
    'platita',
  );
  expect(within(panel).getByText('Plătită · 250 RON')).toHaveAttribute(
    'data-payment-status',
    'platita',
  );
  expect(within(panel).getByText('Neplătită · 200 RON')).toHaveAttribute(
    'data-payment-status',
    'neplatita',
  );
  expect(within(panel).getByText('Pro bono')).toHaveAttribute('data-payment-status', 'pro_bono');
  expect(document.querySelector('[style]')).toBeNull();
});

it('says the fee is missing instead of showing an unpaid zero', async () => {
  useEntities.getState().put('client', id, { fee: 0 });
  const user = open();
  openMore('Date generale');
  const fee = screen.getByLabelText(fields.fee);
  expect(fee).toHaveValue('');
  edit(fields.fee, '180');
  expect(selectClient(useEntities.getState(), id)?.data.fee).toBe(180);
  edit(fields.fee, '');
  expect(selectClient(useEntities.getState(), id)?.data.fee).toBe(0);
  expect(screen.queryByText(t.library.feeRangeError)).toBeNull();
  useEntities.getState().put('session', await createSessionRecord(id), { status: 'finalizata' });
  await user.click(await screen.findByRole('tab', { name: 'Ședințe (1)' }));
  expect(screen.getByText('Neplătită · tarif nesetat')).toBeVisible();
});

it('shows upcoming and recent appointments, allows creating a client-bound appointment and opening protocol', async () => {
  const today = todayIsoDate();
  const in3Days = addDaysIso(today, 3);
  const in5Days = addDaysIso(today, 5);
  const past2Days = addDaysIso(today, -2);
  const past10Days = addDaysIso(today, -10);

  createAppointmentRecord({
    clientId: id,
    date: in3Days,
    startTime: '14:00',
    durationMin: 50,
    status: 'confirmata',
    note: 'Viitoare 1',
    series: { freq: 'weekly', until: null, count: 2 },
  });
  createAppointmentRecord({
    clientId: id,
    date: today,
    startTime: '10:00',
    durationMin: 50,
    status: 'programata',
    note: 'Azi dimineață',
  });
  createAppointmentRecord({
    clientId: id,
    date: in5Days,
    startTime: '16:00',
    durationMin: 50,
    status: 'anulata',
    note: 'Anulată viitoare',
  });
  createAppointmentRecord({
    clientId: id,
    date: past2Days,
    startTime: '11:00',
    durationMin: 50,
    status: 'efectuata',
    note: 'Efectuată recent',
  });
  createAppointmentRecord({
    clientId: id,
    date: past10Days,
    startTime: '09:00',
    durationMin: 50,
    status: 'neprezentare',
    note: 'Mai veche',
  });

  const user = open();
  // Upcoming non-cancelled count: today + 2 recurring occurrences (in3Days, in10Days) = 3 (in5Days is anulata)
  openMore('Programări (3)');

  const panel = screen.getByRole('tabpanel');
  const upcomingGroup = within(panel).getByRole('region', { name: 'Următoarele' });
  const historyGroup = within(panel).getByRole('region', { name: 'Istoric recent' });

  // Upcoming sorted ASC: today (10:00) before in3Days (14:00) before in5Days (16:00)
  const upcomingText = upcomingGroup.textContent ?? '';
  expect(upcomingText.indexOf('Azi dimineață')).toBeLessThan(upcomingText.indexOf('Viitoare 1'));
  expect(upcomingText.indexOf('Viitoare 1')).toBeLessThan(upcomingText.indexOf('Anulată viitoare'));
  expect(within(upcomingGroup).getByText(t.calendar.todayBadge)).toBeVisible();
  expect(within(upcomingGroup).getAllByLabelText(t.calendar.recurringBadge).length).toBeGreaterThan(
    0,
  );

  // Clicking an occurrence opens AppointmentSheet in edit mode
  await user.click(within(upcomingGroup).getByRole('button', { name: /Azi dimineață/ }));
  const editSheet = screen.getByRole('dialog');
  expect(
    within(editSheet).getByRole('heading', { name: t.calendar.editAppointmentTitle }),
  ).toBeVisible();
  await user.click(within(editSheet).getByRole('button', { name: t.common.cancel }));

  // History sorted DESC: past2Days before past10Days
  const historyText = historyGroup.textContent ?? '';
  expect(historyText.indexOf('Efectuată recent')).toBeLessThan(historyText.indexOf('Mai veche'));

  // Create new appointment pre-bound to this client
  await user.click(within(panel).getByRole('button', { name: t.calendar.newAppointment }));
  const sheet = screen.getByRole('dialog');
  expect(within(sheet).getByLabelText(t.calendar.fields.client)).toHaveValue(id);
  fireEvent.change(within(sheet).getByLabelText(t.calendar.fields.date), {
    target: { value: addDaysIso(today, 7) },
  });
  fireEvent.change(within(sheet).getByLabelText(t.calendar.fields.startTime), {
    target: { value: '15:00' },
  });
  await user.click(within(sheet).getByRole('button', { name: t.common.save }));
  expect(selectAppointmentsForClient(useEntities.getState(), id)).toHaveLength(6);

  expect(document.querySelector('[style]')).toBeNull();

  // Quick "Deschide protocolul" on completed appointment navigates to /protocoale/:id
  await user.click(
    within(historyGroup).getByRole('button', { name: t.calendar.actions.openProtocol }),
  );
  const sessions = selectSessionsForClient(useEntities.getState(), id);
  expect(sessions).toHaveLength(1);
  expect(await screen.findByRole('status', { name: 'Protocol' })).toHaveTextContent(
    sessions[0]?.id ?? 'missing',
  );
});

it('delete dialog warns about sessions, payments and appointments, exports CSV without closing, and cascades delete to appointments', async () => {
  const sessionId = await createSessionRecord(id, { date: '2026-04-10' });
  useEntities.getState().put('session', sessionId, {
    paymentStatus: 'platita',
    paymentAmount: 250,
    paymentMethod: 'card',
  });
  const apptId = createAppointmentRecord({
    clientId: id,
    date: addDaysIso(todayIsoDate(), 2),
    startTime: '10:00',
    durationMin: 50,
  });

  const downloadSpy = vi.spyOn(downloadModule, 'downloadBlob').mockImplementation(() => {});
  vi.mocked(api.post).mockClear();

  const user = open();
  openMore(t.dossier.deleteDossier);
  const dialogEl = screen.getByRole('dialog');
  const dialog = within(dialogEl);

  // Warning mentions sessions, payments and appointments
  expect(dialogEl.textContent).toContain('1 ședință');
  expect(dialogEl.textContent).toContain('plățile asociate');
  expect(dialogEl.textContent).toContain('1 programare');

  // Export CSV button triggers download and keeps dialog open
  await user.click(dialog.getByRole('button', { name: t.dossier.deleteExportCsv }));
  expect(downloadSpy).toHaveBeenCalledTimes(1);
  const firstCall = downloadSpy.mock.calls[0];
  if (!firstCall) throw new Error('Expected downloadBlob to be called');
  const [blob, filename] = firstCall;
  expect(filename).toBe('financiar-dosar-001.csv');
  const csvText = await blob.text();
  expect(csvText).toContain('#001');
  expect(csvText).toContain('250');
  expect(csvText).not.toContain('AM');
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByText(t.financial.exportCsvSuccess)).toBeVisible();
  expect(document.querySelector('[style]')).toBeNull();

  // Confirm delete cascades to dossier, session and appointment
  await user.type(dialog.getByRole('textbox'), 'AM');
  await user.click(dialog.getByRole('button', { name: t.dossier.deleteConfirm }));
  expect(await screen.findByRole('heading', { name: 'Bibliotecă' })).toBeVisible();
  for (const key of [id, sessionId, apptId]) {
    expect(useEntities.getState().records.has(key)).toBe(false);
    expect((await localDb.records.get(key))?.deleted).toBeTruthy();
  }
});

it('opens on a summary with the next session, the draft and what the last session concluded', async () => {
  const done = await createSessionRecord(id, { date: '2026-04-10' });
  useEntities.getState().put('session', done, {
    status: 'finalizata',
    q3: 'A povestit despre mutare',
    q5: 'Revenim la jurnal',
  });
  const draft = await createSessionRecord(id, { date: '2026-04-17' });
  useEntities.getState().put('client', id, { planFollowUp: 'Somnul' });
  createAppointmentRecord({
    clientId: id,
    date: addDaysIso(todayIsoDate(), 1),
    startTime: '10:00',
  });
  const user = open();
  const panel = within(screen.getByRole('tabpanel'));
  expect(panel.getByText('Mâine, 10:00')).toBeVisible();
  expect(panel.getByText('Revenim la jurnal')).toBeVisible();
  expect(panel.queryByText('A povestit despre mutare')).toBeNull();
  expect(panel.getByText('Somnul')).toBeVisible();
  expect(panel.getByRole('link', { name: /Continuă ședința 2/ })).toHaveAttribute(
    'href',
    '/protocoale/' + draft,
  );
  await user.click(panel.getByRole('button', { name: 'Vezi programările' }));
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Mai multe');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: /^Înapoi la „Mai multe”/ })).toHaveFocus(),
  );
  expect(screen.getByRole('region', { name: 'Următoarele' })).toBeVisible();
});
it('semnalează lângă „Portal pacient” un răspuns încă necitit', async () => {
  const user = open();
  await user.click(screen.getByRole('tab', { name: 'Mai multe' }));
  expect(screen.getByRole('button', { name: 'Portal pacient' })).toBeVisible();
  act(() =>
    useInbox.setState({
      items: [{ recordId: id, iv: 'm'.repeat(16), expiresAt: '2097-01-01T00:00:00.000Z' }],
    }),
  );
  expect(screen.getByRole('button', { name: 'Portal pacient răspuns nou' })).toBeVisible();
  act(() => useEntities.getState().put('client', id, { seenReply: 'm'.repeat(16) }));
  expect(screen.getByRole('button', { name: 'Portal pacient' })).toBeVisible();
});
it('mută focusul odată cu secțiunea, ca să nu fure textul scris imediat după', async () => {
  // A frame that comes late must not find anything left to do.
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
  onTestFinished(() => void vi.unstubAllGlobals());
  const user = open();
  await user.click(screen.getByRole('tab', { name: 'Mai multe' }));
  await user.click(screen.getByRole('button', { name: 'Date generale' }));
  const back = screen.getByRole('button', { name: /^Înapoi la „Mai multe”/ });
  expect(back).toHaveFocus();
  const name = screen.getByLabelText(fields.displayName);
  act(() => name.focus());
  for (const frame of frames.splice(0)) frame(0);
  expect(name).toHaveFocus();
  await user.keyboard('Ștefania');
  expect(selectClient(useEntities.getState(), id)?.data.displayName).toBe('Ștefania');
  await user.click(back);
  expect(screen.getByRole('button', { name: 'Date generale' })).toHaveFocus();
});
