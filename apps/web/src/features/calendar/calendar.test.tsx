import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDaysIso,
  CLIENT_DEFAULTS,
  DEFAULT_APPOINTMENT_TZ,
  PROFILE_DEFAULTS,
  PROFILE_ID,
  uuid7,
  type AppointmentData,
  type ClientData,
} from '@dc/shared';
import { createAppointmentRecord } from '../../local/appointments';
import { localDb, wipeLocal } from '../../local/db';
import { selectAppointment, useEntities, type ClientRecord } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { saveQueue } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { useNamesHidden } from '../../shell/discretion';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import { CALENDAR_VIEW_STORAGE_KEY } from './calendar-utils';
import { CalendarScreen } from './CalendarScreen';

function must<T>(value: T | null | undefined, label = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be defined`);
  }
  return value;
}

function seedClient(overrides: Partial<ClientData> = {}, id = uuid7()): ClientRecord {
  return useEntities.getState().create('client', id, {
    ...CLIENT_DEFAULTS,
    number: 1,
    numberProvisional: false,
    code: 'AM',
    startDate: '2026-04-01',
    fee: 250,
    ...overrides,
  });
}

function seedAppointment(clientId: string, overrides: Partial<AppointmentData> = {}) {
  const id = createAppointmentRecord({
    clientId,
    date: overrides.date ?? todayIsoDate(),
    startTime: overrides.startTime ?? '10:00',
    durationMin: overrides.durationMin ?? 50,
    status: overrides.status ?? 'programata',
    note: overrides.note ?? '',
    series: overrides.series ?? null,
    tz: overrides.tz ?? DEFAULT_APPOINTMENT_TZ,
  });
  return must(selectAppointment(useEntities.getState(), id), 'seeded appointment');
}

function LocationProbe() {
  const location = useLocation();
  return (
    <>
      <div data-testid="location">
        {location.pathname}
        {location.search}
      </div>
      <div data-testid="location-search">{location.search}</div>
      <div data-testid="location-state">{JSON.stringify(location.state)}</div>
    </>
  );
}

function renderCalendar(
  initialEntry: string | { pathname: string; state?: unknown } = '/calendar',
) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastRegion />
      <Routes>
        <Route
          path="/calendar"
          element={
            <>
              <LocationProbe />
              <CalendarScreen />
            </>
          }
        />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('CalendarScreen', () => {
  beforeEach(async () => {
    localStorage.clear();
    await vault.unlock({
      userId: 'calendar-screen-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    useEntities.getState().create('profile', PROFILE_ID, {
      ...PROFILE_DEFAULTS,
      therapistName: 'Dr. Ioana Pop',
      defaultDurationMin: 50,
      defaultFee: 250,
    });
  });

  afterEach(async () => {
    useNamesHidden.setState(false);
    vi.restoreAllMocks();
    clearToasts();
    localStorage.clear();
    await saveQueue.flush().catch(() => {});
    useEntities.getState().reset();
    await vault.lock();
    await wipeLocal();
    await localDb.open();
  });

  it('afișează Agenda grupată pe zile cu marcajul explicit „· Azi” și status prezență', () => {
    const today = todayIsoDate();
    const tomorrow = addDaysIso(today, 1);
    const clientA = seedClient({ number: 1, code: 'AM' });
    const clientB = seedClient({ number: 2, code: 'BV' });

    seedAppointment(clientA.id, {
      date: today,
      startTime: '10:00',
      durationMin: 50,
      status: 'confirmata',
      series: { freq: 'weekly', until: null, count: 4 },
    });
    seedAppointment(clientB.id, {
      date: tomorrow,
      startTime: '14:00',
      durationMin: 50,
      status: 'efectuata',
    });

    const { container } = renderCalendar('/calendar');

    expect(screen.getByRole('heading', { level: 1, name: t.calendar.title })).toBeInTheDocument();
    expect(screen.getByText(t.calendar.todayBadge)).toBeInTheDocument();
    expect(screen.getAllByText('10:00–10:50')).toHaveLength(4);
    expect(screen.getAllByText('#001 · AM')).toHaveLength(4);
    expect(screen.getByText('14:00–14:50')).toBeInTheDocument();
    expect(screen.getByText('#002 · BV')).toBeInTheDocument();

    const confirmPill = container.querySelector('[data-appt-status="confirmata"]');
    expect(confirmPill).not.toBeNull();
    expect(confirmPill?.textContent).toBe(t.calendar.status.confirmata);

    const donePill = container.querySelector('[data-appt-status="efectuata"]');
    expect(donePill).not.toBeNull();

    // Quick action „Deschide protocolul” for effettuata appointment
    expect(
      screen.getByRole('button', { name: t.calendar.actions.openProtocol }),
    ).toBeInTheDocument();

    // Recurrence indicator for weekly series (4 occurrences in 30-day window)
    expect(screen.getAllByLabelText(t.calendar.recurringBadge)).toHaveLength(4);

    // Zero inline style attributes
    expect(container.querySelectorAll('[style]')).toHaveLength(0);
  });

  it('comută Agendă ↔ Săptămână ↔ Lună și persistă doar preferința de vedere în localStorage', async () => {
    const user = userEvent.setup();
    const today = todayIsoDate();
    const client = seedClient({ number: 1, code: 'AM' });
    seedAppointment(client.id, { date: today, startTime: '09:00', note: 'Notă sensibilă privată' });

    const { container } = renderCalendar('/calendar');

    const agendaBtn = screen.getByRole('button', { name: t.calendar.views.agenda });
    const weekBtn = screen.getByRole('button', { name: t.calendar.views.week });
    const monthBtn = screen.getByRole('button', { name: t.calendar.views.month });

    expect(agendaBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(weekBtn);
    expect(weekBtn).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY)).toBe('saptamana');
    expect(container.querySelectorAll('[style]')).toHaveLength(0);

    await user.click(monthBtn);
    expect(monthBtn).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY)).toBe('luna');
    for (const dayLabel of t.calendar.weekdaysShort) {
      expect(screen.getByText(dayLabel)).toBeInTheDocument();
    }
    expect(container.querySelectorAll('[style]')).toHaveLength(0);

    // Ensure zero clinical data in localStorage
    const allStored = JSON.stringify(localStorage);
    expect(allStored).not.toContain('Notă sensibilă');
    expect(allStored).not.toContain('AM');

    await user.click(agendaBtn);
    expect(localStorage.getItem(CALENDAR_VIEW_STORAGE_KEY)).toBe('agenda');
  });

  it('ascunde numele din agendă, săptămână, lună și formular, păstrând codul', async () => {
    const user = userEvent.setup();
    const client = seedClient({ displayName: 'Ana Test' });
    seedAppointment(client.id);
    useNamesHidden.setState(true);
    const { container } = renderCalendar('/calendar');
    for (const mode of Object.values(t.calendar.views)) {
      await user.click(screen.getByRole('button', { name: mode }));
      expect(container.innerHTML).not.toContain('Ana Test');
      expect(screen.getByText('#001 · AM')).toBeVisible();
    }
    await user.click(screen.getByText('#001 · AM'));
    expect(screen.getByRole('dialog').innerHTML).not.toContain('Ana Test');
    act(() => useNamesHidden.setState(false));
    expect(screen.getByRole('dialog')).toHaveTextContent('Ana Test');
  });

  it('nu repetă ultima zi la navigarea între intervalele agendei', async () => {
    const user = userEvent.setup();
    const client = seedClient();
    seedAppointment(client.id, { date: addDaysIso(todayIsoDate(), 30) });
    renderCalendar('/calendar');
    expect(screen.getByText('10:00–10:50')).toBeVisible();
    await user.click(screen.getByRole('button', { name: t.calendar.nextPeriod }));
    expect(screen.queryByText('10:00–10:50')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.calendar.prevPeriod }));
    expect(screen.getByText('10:00–10:50')).toBeVisible();
  });

  it('navighează înainte/înapoi și revine la Azi', async () => {
    const user = userEvent.setup();
    const today = todayIsoDate();
    const futureDate = addDaysIso(today, 35);
    const client = seedClient({ number: 1, code: 'AM' });
    seedAppointment(client.id, { date: today, startTime: '10:00' });
    seedAppointment(client.id, { date: futureDate, startTime: '16:00' });

    renderCalendar('/calendar');

    expect(screen.getByText('10:00–10:50')).toBeInTheDocument();
    expect(screen.queryByText('16:00–16:50')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t.calendar.nextPeriod }));
    expect(screen.getByText('16:00–16:50')).toBeInTheDocument();
    expect(screen.queryByText('10:00–10:50')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: t.calendar.today }));
    expect(screen.getByText('10:00–10:50')).toBeInTheDocument();
  });

  it('selectează o zi în MonthView și afișează programările acelei zile', async () => {
    const user = userEvent.setup();
    localStorage.setItem(CALENDAR_VIEW_STORAGE_KEY, 'luna');
    const client = seedClient({ number: 3, code: 'CR' });
    seedAppointment(client.id, { date: '2026-06-15', startTime: '11:00', durationMin: 50 });

    renderCalendar({ pathname: '/calendar', state: { date: '2026-06-10' } });

    expect(screen.getByTestId('location-search').textContent).toBe('');
    expect(screen.getByText(t.calendar.emptyDay)).toBeInTheDocument();

    const day15Btn = document.querySelector<HTMLButtonElement>('button[data-date="2026-06-15"]');
    expect(day15Btn).not.toBeNull();
    await user.click(must(day15Btn, 'day 15 button'));

    expect(day15Btn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('11:00–11:50')).toBeInTheDocument();
    expect(screen.getByText('#003 · CR')).toBeInTheDocument();
  });

  it('deschide AppointmentSheet din + Programare, din click pe programare și IcsExportDialog din Exportă .ics', async () => {
    const user = userEvent.setup();
    const today = todayIsoDate();
    const client = seedClient({ number: 1, code: 'AM' });
    seedAppointment(client.id, { date: today, startTime: '10:00' });

    renderCalendar('/calendar');

    // Open new appointment sheet
    await user.click(screen.getByRole('button', { name: t.calendar.newAppointment }));
    expect(
      screen.getByRole('heading', { name: t.calendar.newAppointmentTitle }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.common.cancel }));
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: t.calendar.newAppointmentTitle }),
      ).not.toBeInTheDocument();
    });

    // Click existing appointment -> edit sheet
    await user.click(screen.getByText('10:00–10:50'));
    expect(
      screen.getByRole('heading', { name: t.calendar.editAppointmentTitle }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: t.common.cancel }));
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: t.calendar.editAppointmentTitle }),
      ).not.toBeInTheDocument();
    });

    // Open ICS export dialog
    await user.click(screen.getByRole('button', { name: t.calendar.exportIcs }));
    expect(screen.getByRole('heading', { name: t.calendar.exportIcsTitle })).toBeInTheDocument();
  });

  it('suportă deschiderea prin location.state { openNew: true } fără parametri în URL', async () => {
    seedClient({ number: 1, code: 'AM' });
    renderCalendar({ pathname: '/calendar', state: { date: '2026-07-20', openNew: true } });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: t.calendar.newAppointmentTitle }),
      ).toBeInTheDocument();
    });

    const dialog = screen.getByRole('dialog');
    const dateInput = within(dialog).getByLabelText(t.calendar.fields.date) as HTMLInputElement;
    expect(dateInput.value).toBe('2026-07-20');

    expect(screen.getByTestId('location').textContent).toBe('/calendar');
    expect(screen.getByTestId('location-search').textContent).toBe('');
    await waitFor(() => {
      expect(screen.getByTestId('location-state').textContent).toBe('null');
    });
  });

  it('suportă deschiderea prin location.state { date, appointmentId } fără parametri în URL', async () => {
    const client = seedClient({ number: 1, code: 'AM' });
    const appt = seedAppointment(client.id, { date: '2026-08-12', startTime: '15:00' });

    renderCalendar({
      pathname: '/calendar',
      state: { date: '2026-08-12', appointmentId: appt.id },
    });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: t.calendar.editAppointmentTitle }),
      ).toBeInTheDocument();
    });

    expect(screen.getByTestId('location').textContent).toBe('/calendar');
    expect(screen.getByTestId('location-search').textContent).toBe('');
    await waitFor(() => {
      expect(screen.getByTestId('location-state').textContent).toBe('null');
    });

    // Close and verify no re-open
    await act(async () => {
      screen.getByRole('button', { name: t.common.cancel }).click();
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('heading', { name: t.calendar.editAppointmentTitle }),
      ).not.toBeInTheDocument();
    });
  });
});
