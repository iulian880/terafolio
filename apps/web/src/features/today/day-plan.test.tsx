import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { useMemo } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  expandAppointmentOccurrences,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  uuid7,
  type AppointmentData,
} from '@terafolio/shared';
import { api } from '../../api/client';
import { localDb, wipeLocal } from '../../local/db';
import {
  selectAllSessions,
  selectAppointment,
  selectClients,
  selectSession,
  useEntities,
} from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { createSessionRecord } from '../../local/numbering';
import { vault } from '../../local/vault';
import { clearToasts, ToastRegion } from '../../ui';
import { t } from '../../text/ro';
import { useInbox } from '../portal/inbox';
import { DayPlan, nextCaption } from './DayPlan';
import { dayPart } from './DayScene';

const today = '2027-01-05';

function seedClient() {
  return useEntities.getState().create('client', uuid7(), {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'MX',
    displayName: 'Exemplu privat',
    startDate: '2026-04-01',
    fee: 250,
  });
}
function appointment(clientId: string, patch: Partial<AppointmentData> = {}) {
  return useEntities.getState().create('appointment', uuid7(), {
    clientId,
    date: today,
    startTime: '10:00',
    durationMin: 50,
    status: 'programata',
    sessionId: null,
    series: null,
    tz: DEFAULT_APPOINTMENT_TZ,
    overrides: {},
    note: 'Detalii sensibile',
    ...patch,
  });
}
function Fixture({ hidden = false }: { hidden?: boolean }) {
  const location = useLocation();
  const records = useEntities((state) => state.records);
  const clients = useMemo(
    () => new Map(selectClients({ records }).map((c) => [c.id, c])),
    [records],
  );
  const first = selectClients({ records })[0];
  return (
    <>
      <output data-testid="location">
        {location.pathname}
        {JSON.stringify(location.state)}
      </output>
      <ToastRegion />
      <Link to="/astazi">Redeschide</Link>
      {location.pathname === '/astazi' && (
        <main>
          <DayPlan
            at="09:20"
            clients={clients}
            sessions={selectAllSessions({ records })}
            today={today}
            next={first ? { id: first.id, start: '10:00', end: '10:50' } : undefined}
            hidden={hidden}
          />
        </main>
      )}
    </>
  );
}
function mount(hidden = false) {
  return render(
    <MemoryRouter initialEntries={['/astazi']}>
      <Fixture hidden={hidden} />
    </MemoryRouter>,
  );
}

describe('Astăzi în cabinet', () => {
  beforeEach(async () => {
    localStorage.clear();
    await vault.unlock({ userId: 'desk-test', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
    useEntities
      .getState()
      .put('profile', PROFILE_ID, { ...PROFILE_DEFAULTS, therapistName: 'Exemplu' });
    let nextProtocol = 7;
    vi.spyOn(api, 'post').mockImplementation(async (path) => {
      if (path !== '/counters/protocol/next') throw Error('unexpected network request');
      return { value: nextProtocol++ };
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    clearToasts();
    await saveQueue.flush().catch(() => {});
    await vault.lock();
    await wipeLocal();
    await localDb.open();
    localStorage.clear();
  });
  it('pornește o singură ședință pentru o recurență mutată pe azi și păstrează restul seriei', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const row = appointment(client.id, {
      date: '2027-01-04',
      startTime: '08:00',
      series: { freq: 'weekly', count: 3, until: null },
      overrides: {
        '2027-01-04': {
          hlc: vault.hlc.tick(),
          date: today,
          startTime: '10:00',
          status: 'confirmata',
        },
      },
    });
    mount();
    expect(screen.getByRole('heading', { name: '10:00 · Exemplu privat' })).toBeVisible();
    expect(screen.getByText(t.calendar.recurringBadge)).toBeInTheDocument();
    expect(screen.queryByText('Detalii sensibile')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Începe ședința' }));
    await waitFor(() => expect(screen.queryByRole('main')).toBeNull());
    const sessions = selectAllSessions(useEntities.getState());
    expect(sessions).toHaveLength(1);
    const session = sessions[0];
    expect(session?.data).toMatchObject({
      date: today,
      appointmentId: row.id,
      clientId: client.id,
      protocolNo: 7,
      status: 'in_lucru',
    });
    expect(screen.getByTestId('location')).toHaveTextContent('/protocoale/' + session?.id);
    const updated = selectAppointment(useEntities.getState(), row.id);
    if (!updated) throw Error('missing appointment');
    const occurrences = expandAppointmentOccurrences(row.id, updated.data, today, '2027-01-19');
    expect(occurrences.map((o) => [o.effectiveDate, o.startTime, o.status, o.sessionId])).toEqual([
      [today, '10:00', 'efectuata', session?.id],
      ['2027-01-11', '08:00', 'programata', null],
      ['2027-01-18', '08:00', 'programata', null],
    ]);
    await user.click(screen.getByRole('link', { name: 'Redeschide' }));
    await user.click(screen.getByRole('link', { name: /Protocol ·/ }));
    expect(api.post).toHaveBeenCalledTimes(1);
  });
  it('ascunde numele, sumele și etichetele sensibile, inclusiv în protocoalele deschise', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    appointment(client.id);
    const owed = await createSessionRecord(client.id, { date: '2026-12-29' });
    useEntities.getState().put('session', owed, { status: 'finalizata', paymentAmount: 760 });
    mount(true);
    const start = screen.getByRole('button', { name: 'Începe · MX · 10:00' });
    expect(screen.getByRole('main').innerHTML).not.toContain('Exemplu privat');
    expect(screen.getByText('•••')).toBeVisible();
    expect(screen.getByRole('main').innerHTML).not.toContain('760 RON');
    await user.click(start);
    await waitFor(() => expect(screen.queryByRole('main')).toBeNull());
    await user.click(screen.getByRole('link', { name: 'Redeschide' }));
    expect(screen.getByText('Protocoale de finalizat (1)')).toBeVisible();
    expect(screen.getByText('MX · Ședința 2')).toBeVisible();
    expect(screen.getByRole('main').innerHTML).not.toContain('Exemplu privat');
    expect(screen.getByRole('link', { name: /Protocol · MX/ })).toBeVisible();
  });
  it('nu pornește programări anulate sau neprezentări și ignoră excepțiile șterse', () => {
    const client = seedClient();
    appointment(client.id, { status: 'anulata' });
    appointment(client.id, { status: 'neprezentare', startTime: '12:00' });
    appointment(client.id, {
      startTime: '13:00',
      series: { freq: 'weekly', count: 2, until: null },
      overrides: { [today]: { deleted: true, hlc: vault.hlc.tick() } },
    });
    mount();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Începe/ })).toBeNull();
    expect(screen.queryByText('13:00')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
  });
  it('evită dublurile și abandonează pornirea când ora se schimbă în timpul alocării', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const row = appointment(client.id);
    let finish!: () => void;
    vi.mocked(api.post).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ value: 7 });
        }),
    );
    mount();
    await user.dblClick(screen.getByRole('button', { name: 'Începe ședința' }));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Începe ·/ })).toBeDisabled();
    await act(async () => {
      useEntities.getState().put('appointment', row.id, { startTime: '16:00' });
      finish();
    });
    expect(selectAllSessions(useEntities.getState())).toHaveLength(0);
    expect(selectAppointment(useEntities.getState(), row.id)?.data.status).toBe('programata');
    expect(screen.getByText('16:00')).toBeVisible();
    expect(screen.getByTestId('location')).toHaveTextContent('/astazi');
  });
  it('nu dublează protocolul pornit pe alt dispozitiv în timpul rezervării numărului', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const row = appointment(client.id);
    let finish!: () => void;
    vi.mocked(api.post).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ value: 8 });
        }),
    );
    mount();
    await user.click(screen.getByRole('button', { name: 'Începe ședința' }));
    await act(async () => {
      const sessionId = await createSessionRecord(client.id, {
        date: today,
        appointmentId: row.id,
      });
      useEntities.getState().put('appointment', row.id, { status: 'efectuata', sessionId });
      finish();
    });
    const sessions = selectAllSessions(useEntities.getState());
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.data.protocolNo).toBe(7);
    expect(screen.getByRole('link', { name: /Protocol ·/ })).toHaveAttribute(
      'href',
      '/protocoale/' + sessions[0]?.id,
    );
  });
  it('fără programări azi, oferă dosarele recente în locul agendei', () => {
    const client = seedClient();
    mount();
    expect(screen.getByRole('heading', { name: 'Agenda e liberă' })).toBeVisible();
    const recent = within(screen.getByRole('region', { name: 'Dosare recente' }));
    expect(recent.getByRole('link', { name: 'Exemplu privat' })).toHaveAttribute(
      'href',
      '/biblioteca/' + client.id,
    );
  });
  it('după ultima ședință spune că ziua s-a încheiat și ce urmează', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    appointment(client.id, { status: 'efectuata' });
    appointment(client.id, { date: '2027-01-06', startTime: '08:00', status: 'anulata' });
    appointment(client.id, { date: '2027-01-06', startTime: '11:00' });
    const { unmount } = mount();
    expect(screen.getByRole('heading', { name: 'Nicio ședință rămasă azi' })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Mâine, 11:00 · Exemplu privat' }));
    expect(screen.getByTestId('location').textContent).toBe(
      '/calendar' + JSON.stringify({ date: '2027-01-06' }),
    );
    unmount();
    mount(true);
    expect(screen.getByRole('link', { name: 'Mâine, 11:00 · MX' })).toBeVisible();
  });
  it('încasează o ședință restantă direct din ecranul zilei, cu anulare', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    const owed = await createSessionRecord(client.id, { date: '2026-12-29' });
    useEntities.getState().put('session', owed, { status: 'finalizata', paymentAmount: 1760 });
    // The session that runs today is not owed yet.
    const running = await createSessionRecord(client.id, { date: today });
    useEntities.getState().put('session', running, { paymentAmount: 200 });
    mount();
    const list = within(screen.getByRole('region', { name: 'De încasat' }));
    expect(list.getByText('1.760 RON')).toBeVisible();
    await user.click(list.getByRole('button', { name: /^Încasează · Exemplu privat/ }));
    await user.click(list.getByRole('button', { name: 'Transfer' }));
    const payment = () => selectSession(useEntities.getState(), owed)?.data;
    expect(payment()).toMatchObject({ paymentStatus: 'platita', paymentMethod: 'transfer' });
    expect(screen.queryByRole('region', { name: 'De încasat' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Anulează' }));
    expect(payment()).toMatchObject({ paymentStatus: 'neplatita', paymentMethod: null });
    expect(screen.getByRole('region', { name: 'De încasat' })).toBeVisible();
  });
  it('deschide formularul de programare pentru azi când agenda e liberă', async () => {
    const user = userEvent.setup();
    seedClient();
    mount();
    await user.click(
      within(screen.getByRole('main')).getByRole('link', { name: 'Adaugă o programare' }),
    );
    expect(screen.getByTestId('location').textContent).toBe(
      '/calendar' + JSON.stringify({ date: today, openNew: true }),
    );
  });
  it('pune răspunsurile pacienților înaintea agendei și respectă numele ascunse', () => {
    const client = seedClient();
    appointment(client.id);
    useInbox.setState({
      items: [{ recordId: client.id, iv: 'm'.repeat(16), expiresAt: '2097-01-01T00:00:00.000Z' }],
    });
    const { unmount } = mount();
    const titles = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(titles.slice(1, 3)).toEqual(['Răspunsuri de la pacienți (1)', 'Agenda zilei']);
    expect(screen.getByRole('button', { name: /^Exemplu privat Răspuns nou/ })).toBeVisible();
    unmount();
    mount(true);
    expect(screen.getByRole('button', { name: /^MX Răspuns nou/ })).toBeVisible();
  });

  it('are la îndemână mementourile pentru ședințele de mâine', () => {
    const client = seedClient();
    appointment(client.id, { date: '2027-01-06', startTime: '11:00' });
    mount(true);
    const region = screen.getByRole('region', { name: 'Mementouri pentru mâine' });
    expect(within(region).getByRole('link', { name: /WhatsApp · MX, 11:00/ })).toBeVisible();
  });

  it('arată concluzia ultimei ședințe finalizate, nu și când numele sunt ascunse', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    appointment(client.id);
    for (const [date, q5, status] of [
      ['2026-12-22', 'Concluzie mai veche', 'finalizata'],
      ['2026-12-29', 'Revenim la jurnal', 'finalizata'],
      ['2027-01-04', 'Ciornă nescrisă până la capăt', 'in_lucru'],
    ] as const) {
      const id = await createSessionRecord(client.id, { date });
      useEntities.getState().put('session', id, { q5, status });
    }
    const view = mount();
    await user.click(screen.getByText('De la ultima ședință'));
    expect(screen.getByText('Revenim la jurnal')).toBeVisible();
    expect(screen.queryByText('Concluzie mai veche')).toBeNull();
    expect(screen.queryByText('Ciornă nescrisă până la capăt')).toBeNull();
    view.unmount();
    mount(true);
    expect(screen.queryByText('Revenim la jurnal')).toBeNull();
  });
});

describe('ora din zi', () => {
  it('schimbă lumina la orele stabilite', () => {
    expect(
      ['04:59', '05:00', '08:59', '09:00', '16:59', '17:00', '20:59', '21:00'].map(dayPart),
    ).toEqual(['night', 'dawn', 'dawn', 'day', 'day', 'dusk', 'dusk', 'night']);
  });
  it('spune cât mai este până la ședință', () => {
    expect(nextCaption('10:00', '10:50', '09:59')).toBe('Peste 1 minut');
    expect(nextCaption('10:00', '10:50', '09:35')).toBe('Peste 25 de minute');
    expect(nextCaption('14:00', '14:50', '09:00')).toBe('Următoarea ședință');
    expect(nextCaption('10:00', '10:50', '10:20')).toBe('În program până la 10:50');
  });
});
