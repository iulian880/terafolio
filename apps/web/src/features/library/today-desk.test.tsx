import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { useMemo, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  expandAppointmentOccurrences,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  uuid7,
  type AppointmentData,
} from '@dc/shared';
import { api } from '../../api/client';
import { localDb, wipeLocal } from '../../local/db';
import {
  selectAllSessions,
  selectAppointment,
  selectClients,
  useEntities,
} from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { createSessionRecord } from '../../local/numbering';
import { vault } from '../../local/vault';
import { clearToasts, ToastRegion } from '../../ui';
import { t } from '../../text/ro';
import { TodayDesk } from './TodayDesk';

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
  const [open, setOpen] = useState(true);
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
      <button onClick={() => setOpen(true)}>Redeschide</button>
      {open && (
        <TodayDesk
          clients={clients}
          sessions={selectAllSessions({ records })}
          today={today}
          next={first ? { id: first.id, start: '10:00', end: '10:50' } : undefined}
          close={() => setOpen(false)}
          hidden={hidden}
          unpaid={760}
        />
      )}
    </>
  );
}
function mount(hidden = false) {
  return render(
    <MemoryRouter initialEntries={['/biblioteca']}>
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
    vi.spyOn(api, 'post').mockImplementation(async (path) => {
      if (path !== '/counters/protocol/next') throw Error('unexpected network request');
      return { value: 7 };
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
    expect(screen.getByText('10:00 · Exemplu privat')).toBeVisible();
    expect(screen.getByText(t.calendar.recurringBadge)).toBeInTheDocument();
    expect(screen.queryByText('Detalii sensibile')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Începe ședința' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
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
    await user.click(screen.getByRole('button', { name: 'Redeschide' }));
    await user.click(screen.getByRole('link', { name: /Protocol ·/ }));
    expect(api.post).toHaveBeenCalledTimes(1);
  });
  it('ascunde numele, sumele și etichetele sensibile, inclusiv în protocoalele deschise', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    appointment(client.id);
    mount(true);
    const start = screen.getByRole('button', { name: 'Începe · MX · 10:00' });
    expect(screen.getByRole('dialog').innerHTML).not.toContain('Exemplu privat');
    expect(screen.getByText('•••')).toBeVisible();
    expect(screen.getByRole('dialog').innerHTML).not.toContain('760 lei');
    await user.click(start);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Redeschide' }));
    await user.click(screen.getByText('Protocoale în lucru (1)'));
    expect(screen.getByText('MX · Ședința 1')).toBeVisible();
    expect(screen.getByRole('dialog').innerHTML).not.toContain('Exemplu privat');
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
    expect(screen.getByTestId('location')).toHaveTextContent('/biblioteca');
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
  it('păstrează doar preferințe vizuale și deschide formularul de programare pentru azi', async () => {
    const user = userEvent.setup();
    seedClient();
    mount();
    await user.click(screen.getByText('Personalizează panoul'));
    await user.click(screen.getByRole('checkbox', { name: 'De încasat' }));
    expect(localStorage.getItem('dc.today.widgets')).toBe('110');
    expect(screen.queryByText('760 lei')).toBeNull();
    await user.click(
      within(screen.getByRole('dialog')).getByRole('link', { name: 'Adaugă o programare' }),
    );
    expect(screen.getByTestId('location').textContent).toBe(
      '/calendar' + JSON.stringify({ date: today, openNew: true }),
    );
  });
});
