import 'fake-indexeddb/auto';
import { addDaysIso, CLIENT_DEFAULTS, DEFAULT_APPOINTMENT_TZ, uuid7 } from '@terafolio/shared';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../api/client';
import { wipeLocal } from '../../local/db';
import {
  selectAppointments,
  selectClients,
  selectSessionsForClient,
  useEntities,
  type Payload,
} from '../../local/entities';
import { createSessionRecord, todayIsoDate } from '../../local/numbering';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { visibleClient } from '../../shell/discretion';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { ProtocolScreen } from '../protocol/ProtocolScreen';
import { createClientSearch, practiceIndex } from '../library/library-utils';
import { searchCommandItems } from './search-index';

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
function LocationProbe() {
  const loc = useLocation();
  return (
    <>
      <output data-testid="location">{loc.pathname + loc.search}</output>
      <output data-testid="location-search">{loc.search}</output>
      <output data-testid="location-state">{JSON.stringify(loc.state)}</output>
    </>
  );
}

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
        <Route
          path="/protocoale/:sessionId"
          element={
            <>
              <ProtocolScreen />
              <LocationProbe />
            </>
          }
        />
        <Route path="/calendar" element={<LocationProbe />} />
        <Route path="/rapoarte" element={<LocationProbe />} />
        <Route path="/rapoarte/financiar" element={<LocationProbe />} />
        <Route path="/financiar" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}
const input = () => screen.getByRole('combobox');
const shortcut = '{Control>}k{/Control}';
it('caută în 1.000 de dosare și 10.000 de protocoale fără să reconstruiască previzualizările la tastare', async () => {
  await saveQueue.flush();
  const sampleClient = selectClients(useEntities.getState())[0];
  const sampleSession = selectSessionsForClient(useEntities.getState(), clientId)[0];
  if (!sampleClient || !sampleSession) throw Error('Missing sample');
  const clients = Array.from({ length: 1_000 }, (_, i) => ({
    ...sampleClient,
    id: 'client-' + i,
    data: {
      ...sampleClient.data,
      number: i + 1,
      code: String(i + 1),
      displayName: 'Șerban ' + (i + 1),
      notes: 'Observații ' + (i + 1),
    },
  }));
  let previews = 0;
  const sessions = Array.from({ length: 10_000 }, (_, i) => ({
    ...sampleSession,
    id: 'session-' + i,
    data: {
      ...sampleSession.data,
      clientId: 'client-' + (i % 1_000),
      protocolNo: i + 1,
      get q1() {
        previews++;
        return 'Ședință de probă ' + (i + 1);
      },
    },
  }));
  const records = new Map<string, Payload>();
  for (const record of [...clients, ...sessions]) records.set(record.id, record);
  useEntities.setState({ records });
  const search = createClientSearch();
  const index = practiceIndex([], sessions, '2026-03-01');
  expect(index.counts.get('client-999')).toBe(10);
  expect(search(clients, 'serban 1000', 'toate').map((c) => c.id)).toEqual(['client-999']);
  expect(search(clients, 'observatii 1000', 'activ')).toHaveLength(1);
  expect(
    search(
      clients.map((c) => visibleClient(c, true)),
      'serban',
      'toate',
    ),
  ).toHaveLength(0);
  const user = open();
  await user.keyboard(shortcut);
  const combo = input();
  const initialReads = previews;
  expect(initialReads).toBeGreaterThanOrEqual(10_000);
  expect(screen.getAllByRole('option')).toHaveLength(60);
  await user.click(screen.getByRole('button', { name: 'Rezultatele următoare' }));
  expect(combo).toHaveFocus();
  expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-posinset', '61');
  fireEvent.change(combo, { target: { value: 'sedinta de proba' } });
  expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-setsize', '10000');
  await user.keyboard('{ArrowUp}');
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Protocol 10000');
  fireEvent.change(combo, { target: { value: 'sedinta de proba 10000' } });
  expect(screen.getByRole('option')).toHaveTextContent('Protocol 10000');
  expect(previews).toBe(initialReads);
});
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
  expect(screen.getAllByRole('option')).toHaveLength(3);
  await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByDisplayValue('0014')).toBeVisible();
});
it('deschide protocolul la locul găsit, iar istoricul browserului nu primește textul', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const q3 = 'Am urmărit respirația. '.repeat(30) + 'A visat un tren albastru.';
  useEntities.getState().put('session', id, { q3 });
  const user = open();
  await user.keyboard(shortcut + 'tren albastru');
  const option = screen.getByRole('option');
  expect(option).toHaveTextContent('Protocol 0014');
  expect(option).toHaveTextContent('01.03.2026');
  expect(option.querySelector('mark')).toHaveTextContent('tren albastru');
  expect(document.querySelector('[style]')).toBeNull();
  await user.keyboard('{Enter}');
  const answer = await screen.findByLabelText(t.protocol.questions.q3);
  const mark = () => document.querySelector('mark');
  expect(mark()).toHaveTextContent('tren albastru');
  expect(answer.parentElement).toContainElement(mark());
  expect(scroll.mock.contexts).toContain(mark());
  expect(scroll).toHaveBeenLastCalledWith({ block: 'center' });
  // Focus lands on the question, not in the text: a key still held down must not write there.
  expect(answer).not.toHaveFocus();
  expect(document.activeElement).toContainElement(answer);
  expect(JSON.parse(screen.getByTestId('location-state').textContent ?? 'null')).toEqual({
    find: { field: 'q3', start: q3.indexOf('tren'), end: q3.length - 1, length: q3.length },
  });
  expect(screen.getByTestId('location')).toHaveTextContent('/protocoale/' + id);
  await user.type(answer, ' Încă un gând.');
  expect(mark()).toBeNull();
  expect(answer).toHaveFocus();
});
it('deschide notițele rapide când cuvântul e acolo, chiar dacă protocolul e deja pe ecran', async () => {
  useEntities.getState().put('session', id, { noteDraft: 'De întrebat despre bunica' });
  const user = open('/protocoale/' + id);
  expect(screen.queryByLabelText('Notițe rapide')).toBeNull();
  await user.keyboard(shortcut + 'bunica{Enter}');
  expect(await screen.findByLabelText('Notițe rapide')).toHaveValue('De întrebat despre bunica');
  expect(document.querySelector('mark')).toHaveTextContent('bunica');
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
it('keeps the shortcut in full screen and dismisses only the palette on Escape', async () => {
  const user = open('/protocoale/' + id);
  const exit = () => screen.queryByRole('button', { name: t.protocol.focusExit });
  await user.keyboard(shortcut + 'ecran{Enter}');
  expect(exit()).toBeVisible();
  await user.keyboard(shortcut);
  expect(input()).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(exit()).toBeVisible();
  await user.keyboard(shortcut + 'ecran{Enter}');
  expect(exit()).toBeNull();
});
it('creates a session for the active dossier', async () => {
  const user = open('/biblioteca/' + clientId);
  await user.keyboard(shortcut + 'sedinta{Enter}');
  expect(await screen.findByDisplayValue('0015')).toBeVisible();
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

it('searches appointments by code, date (RO and ISO), time and status, navigating via location.state with zero query params', async () => {
  const today = todayIsoDate();
  const apptDate = addDaysIso(today, 3);
  const [y, m, d] = apptDate.split('-');
  const roDate = `${d}.${m}.${y}`;
  const apptId = uuid7();
  const cancelledId = uuid7();

  useEntities.getState().create('appointment', apptId, {
    clientId,
    date: apptDate,
    startTime: '14:30',
    tz: DEFAULT_APPOINTMENT_TZ,
    durationMin: 50,
    status: 'confirmata',
    note: 'Notă clinică confidențială',
    series: { freq: 'weekly', until: null, count: 2 },
    overrides: {},
    sessionId: null,
  });
  useEntities.getState().create('appointment', cancelledId, {
    clientId,
    date: addDaysIso(today, 4),
    startTime: '16:00',
    tz: DEFAULT_APPOINTMENT_TZ,
    durationMin: 50,
    status: 'anulata',
    note: '',
    series: null,
    overrides: {},
    sessionId: null,
  });

  const user = open();
  await user.keyboard(shortcut);
  expect(document.querySelector('[style]')).toBeNull();
  expect(screen.getByText(t.command.groups.appointments)).toBeVisible();
  expect(screen.queryByText(/16:00/)).toBeNull();

  for (const q of [roDate, apptDate, '14:30', 'confirmata', 'recurenta']) {
    await user.type(input(), q);
    const options = screen.getAllByRole('option');
    expect(options.length).toBeGreaterThanOrEqual(1);
    expect(options[0]).toHaveTextContent(`${roDate} · 14:30 · #001 · AM`);
    expect(options[0]).toHaveTextContent(t.calendar.status.confirmata);
    expect(options[0]).toHaveTextContent(t.calendar.recurringBadge);
    await user.clear(input());
  }

  await user.type(input(), apptDate);
  await user.keyboard('{Enter}');
  const location = await screen.findByTestId('location');
  expect(location).toHaveTextContent('/calendar');
  expect(screen.getByTestId('location-search')).toHaveTextContent('');
  expect(JSON.parse(screen.getByTestId('location-state').textContent ?? 'null')).toEqual({
    date: apptDate,
    appointmentId: apptId,
  });
  expect(location.textContent).not.toContain(apptDate);
  expect(location.textContent).not.toContain(apptId);
  expect(location.textContent).not.toContain('AM');
  expect(location.textContent).not.toContain('Notă');
});

it('executes Calendar, Rapoarte, Financiar and + Programare nouă actions from the palette', async () => {
  const user = open();
  await user.keyboard(shortcut);
  await user.click(screen.getByRole('option', { name: t.command.actions.newAppointment }));
  expect(await screen.findByTestId('location')).toHaveTextContent('/calendar');
  expect(screen.getByTestId('location-search')).toHaveTextContent('');
  expect(JSON.parse(screen.getByTestId('location-state').textContent ?? 'null')).toEqual({
    openNew: true,
  });

  cleanup();
  const user2 = open();
  await user2.keyboard(shortcut);
  await user2.click(screen.getByRole('option', { name: t.command.actions.calendar }));
  expect(await screen.findByTestId('location')).toHaveTextContent('/calendar');

  cleanup();
  const user3 = open();
  await user3.keyboard(shortcut);
  await user3.click(screen.getByRole('option', { name: t.command.actions.reports }));
  expect(await screen.findByTestId('location')).toHaveTextContent('/rapoarte');

  cleanup();
  const user4 = open();
  await user4.keyboard(shortcut);
  await user4.click(screen.getByRole('option', { name: t.command.actions.financial }));
  expect(await screen.findByTestId('location')).toHaveTextContent('/rapoarte/financiar');
});

it('clears appointments and query from DOM immediately on vault.lock()', async () => {
  const today = todayIsoDate();
  const apptDate = addDaysIso(today, 2);
  const apptId = uuid7();
  useEntities.getState().create('appointment', apptId, {
    clientId,
    date: apptDate,
    startTime: '09:15',
    tz: DEFAULT_APPOINTMENT_TZ,
    durationMin: 50,
    status: 'programata',
    note: '',
    series: null,
    overrides: {},
    sessionId: null,
  });

  const user = open();
  await user.keyboard(shortcut);
  await user.type(input(), '09:15');
  expect(screen.getByRole('option')).toHaveTextContent('09:15');
  expect(document.querySelector('[style]')).toBeNull();

  await act(async () => vault.lock());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(/09:15/)).toBeNull();
  expect(screen.queryByDisplayValue('09:15')).toBeNull();
});

it('caps empty-query appointments to 30 chronological occurrences while searching all 60 days when query is non-empty', () => {
  const today = '2026-12-14';
  const records = useEntities.getState().records;
  const clients = selectClients({ records });

  // Create 35 appointments across 55 days (plus 1 outside the 60-day window)
  for (let i = 0; i < 35; i++) {
    useEntities.getState().create('appointment', uuid7(), {
      clientId,
      date: addDaysIso(today, i + 1),
      startTime: i === 34 ? '18:45' : '10:00',
      tz: DEFAULT_APPOINTMENT_TZ,
      durationMin: 50,
      status: 'programata',
      note: '',
      series: null,
      overrides: {},
      sessionId: null,
    });
  }
  useEntities.getState().create('appointment', uuid7(), {
    clientId,
    date: addDaysIso(today, 65),
    startTime: '19:55',
    tz: DEFAULT_APPOINTMENT_TZ,
    durationMin: 50,
    status: 'programata',
    note: '',
    series: null,
    overrides: {},
    sessionId: null,
  });

  const appointments = selectAppointments(useEntities.getState());
  const emptyResults = searchCommandItems('', {
    clients,
    sessions: [],
    appointments,
    todayIso: today,
  });
  const emptyAppts = emptyResults.filter((item) => item.group === 'appointments');
  expect(emptyAppts).toHaveLength(30);
  expect(emptyAppts[0]?.date).toBe(addDaysIso(today, 1));
  expect(emptyAppts[29]?.date).toBe(addDaysIso(today, 30));

  // Occurrence #35 (day +35, 18:45) is beyond the 30-item default cap, but found on search
  const foundBeyondCap = searchCommandItems('18:45', {
    clients,
    sessions: [],
    appointments,
    todayIso: today,
  });
  expect(foundBeyondCap.filter((item) => item.group === 'appointments')).toHaveLength(1);

  // Occurrence on day +65 (19:55) is outside the 60-day window
  const outsideWindow = searchCommandItems('19:55', {
    clients,
    sessions: [],
    appointments,
    todayIso: today,
  });
  expect(outsideWindow.filter((item) => item.group === 'appointments')).toHaveLength(0);

  // Backward compatibility when appointments is omitted
  const legacyResults = searchCommandItems('', { clients, sessions: [] });
  expect(legacyResults.filter((item) => item.group === 'appointments')).toHaveLength(0);
});
