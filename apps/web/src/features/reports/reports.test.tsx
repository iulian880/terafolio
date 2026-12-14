import 'fake-indexeddb/auto';
import {
  CLIENT_DEFAULTS,
  uuid7,
  type AppointmentData,
  type ClientData,
  type SessionData,
} from '@dc/shared';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computePracticeReport } from '../../lib/reports';
import { wipeLocal } from '../../local/db';
import {
  selectAllSessions,
  selectAppointments,
  selectClients,
  useEntities,
} from '../../local/entities';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { FinancialScreen } from '../financial/FinancialScreen';
import { DashboardScreen } from './DashboardScreen';
import { ReportsLayout } from './ReportsLayout';

vi.mock('../../local/numbering', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../local/numbering')>()),
  todayIsoDate: () => '2027-01-10',
}));

const TODAY = '2027-01-10';
const r = t.reports;
const ids = { a: uuid7(), b: uuid7(), c: uuid7() };

function client(number: number, code: string, status: ClientData['status']): ClientData {
  return {
    ...CLIENT_DEFAULTS,
    number,
    numberProvisional: false,
    code,
    status,
    startDate: '2026-01-01',
  };
}

function session(clientId: string, date: string, patch: Partial<SessionData> = {}): SessionData {
  return {
    clientId,
    protocolNo: 1,
    protocolProvisional: false,
    sessionNo: 1,
    date,
    durationMin: 50,
    therapistName: '',
    clientLabel: '',
    q1: '',
    q2: '',
    q3: '',
    q4: '',
    q5: '',
    status: 'finalizata',
    finalizedAt: 1,
    editedAfterFinalizeAt: null,
    revisions: [],
    supervision: false,
    paymentStatus: 'neplatita',
    paymentMethod: null,
    paymentAmount: 0,
    appointmentId: null,
    ...patch,
  };
}

function appointment(
  date: string,
  status: AppointmentData['status'],
  startTime = '10:00',
): AppointmentData {
  return {
    clientId: ids.a,
    date,
    startTime,
    tz: 'Europe/Bucharest',
    durationMin: 50,
    status,
    note: '',
    series: null,
    overrides: {},
    sessionId: null,
  };
}

function seed() {
  const store = useEntities.getState();
  store.create('client', ids.a, client(1, 'AA', 'activ'));
  store.create('client', ids.b, client(2, 'BB', 'pauza'));
  store.create('client', ids.c, client(3, 'CC', 'incheiat'));
  const paid = (amount: number, method: SessionData['paymentMethod']) => ({
    paymentStatus: 'platita' as const,
    paymentAmount: amount,
    paymentMethod: method,
  });
  store.create('session', uuid7(), session(ids.a, '2027-01-05', paid(200, 'card')));
  store.create('session', uuid7(), session(ids.a, '2026-12-20', paid(150, 'cash')));
  store.create('session', uuid7(), session(ids.a, '2026-02-01', paid(100, 'transfer')));
  store.create('session', uuid7(), session(ids.a, '2026-01-31', paid(999, 'cash')));
  store.create('session', uuid7(), session(ids.b, '2027-01-08', { paymentAmount: 300 }));
  for (const [date, status, time] of [
    ['2026-09-01', 'anulata', '10:00'],
    ['2026-12-01', 'anulata', '10:00'],
    ['2026-12-08', 'neprezentare', '10:00'],
    ['2026-12-15', 'efectuata', '10:00'],
    ['2026-12-22', 'efectuata', '10:00'],
    ['2027-01-10', 'programata', '12:00'],
    ['2027-01-12', 'anulata', '09:00'],
    ['2027-01-16', 'confirmata', '09:00'],
    ['2027-01-17', 'programata', '09:00'],
  ] as const)
    store.create('appointment', uuid7(), appointment(date, status, time));
}

beforeEach(async () => {
  await vault.unlock({ userId: 'reports', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
});

afterEach(async () => {
  await vault.lock();
  await wipeLocal();
});

describe('computePracticeReport', () => {
  it('computes statuses, monthly series across the year change, revenue mix and the 90-day rate', () => {
    seed();
    const { records } = useEntities.getState();
    const report = computePracticeReport(
      selectClients({ records }),
      selectAllSessions({ records }),
      selectAppointments({ records }),
      TODAY,
    );
    expect(report.byStatus).toEqual({ activ: 1, pauza: 1, incheiat: 1 });
    expect(report.sessionsThisMonth).toBe(2);
    expect(report.sessionsByMonth.map((m) => m.yearMonth)).toEqual([
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
    ]);
    expect(report.sessionsByMonth.map((m) => m.count)).toEqual([
      1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2,
    ]);
    expect(report.revenueByMethod).toEqual({
      cash: 150,
      card: 200,
      transfer: 100,
      unspecified: 0,
      total: 450,
    });
    expect(report.revenueByMonth.at(-1)).toMatchObject({ card: 200, total: 200 });
    // Window 2026-10-13..2027-01-10: 4 December occurrences + today.
    expect(report.windowOccurrences).toBe(5);
    expect(report.cancelled).toBe(1);
    expect(report.noShow).toBe(1);
    expect(report.cancellationRate).toBeCloseTo(0.4);
    expect(report.upcoming.map((u) => [u.date, u.startTime, u.clientLabel])).toEqual([
      ['2027-01-10', '12:00', '#001 · AA'],
      ['2027-01-16', '09:00', '#001 · AA'],
    ]);
  });

  it('returns a null rate instead of dividing by zero when nothing was scheduled', () => {
    const report = computePracticeReport([], [], [], TODAY);
    expect(report.cancellationRate).toBeNull();
    expect(report.windowOccurrences).toBe(0);
    expect(report.upcoming).toEqual([]);
    expect(report.revenueByMethod.total).toBe(0);
  });
});

describe('DashboardScreen', () => {
  function renderReports() {
    render(
      <MemoryRouter initialEntries={['/rapoarte']}>
        <Routes>
          <Route path="/rapoarte" element={<ReportsLayout />}>
            <Route index element={<DashboardScreen />} />
            <Route path="financiar" element={<FinancialScreen embedded />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    return userEvent.setup();
  }

  it('shows KPIs, keyboard-explorable SVG charts without inline styles, and the financial sub-tab', async () => {
    seed();
    const user = renderReports();
    expect(screen.getByRole('heading', { level: 1, name: r.title })).toBeVisible();
    expect(screen.getByText('40%')).toBeVisible();
    expect(screen.getByText(r.rateDetail(1, 1, 5))).toBeVisible();

    const sessions = screen.getByRole('region', { name: r.charts.sessions12Months });
    const december = within(sessions).getByRole('button', { name: 'dec 2026: 1 ședință' });
    fireEvent.focus(december);
    expect(december).toHaveAttribute('aria-pressed', 'true');
    expect(within(sessions).getByText('dec 2026')).toBeVisible();

    const revenue = screen.getByRole('region', { name: r.charts.revenue12Months });
    const january = within(revenue).getByRole('button', { name: /^ian 2027: 200 RON/ });
    await user.click(january);
    expect(january).toHaveAttribute('aria-pressed', 'true');
    expect(within(revenue).getByText(r.revenueTotal('450 RON'))).toBeVisible();

    const upcoming = screen.getByRole('region', { name: r.kpi.upcomingAppointments });
    expect(within(upcoming).getAllByRole('listitem')).toHaveLength(2);
    expect(document.querySelector('[style]')).toBeNull();

    await user.click(screen.getByRole('link', { name: r.tabs.financial }));
    expect(screen.getByRole('heading', { level: 2, name: t.financial.title })).toBeVisible();
    expect(screen.getByRole('link', { name: r.tabs.financial })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows empty states when there is no data yet', () => {
    renderReports();
    expect(screen.getAllByText(r.charts.empty)).toHaveLength(2);
    expect(screen.getByText(r.noRate)).toBeVisible();
    expect(screen.getByText(r.kpi.upcomingEmpty)).toBeVisible();
  });
});
