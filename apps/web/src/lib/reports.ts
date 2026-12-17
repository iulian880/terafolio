import { addDaysIso, expandAppointmentOccurrences, type ClientStatus } from '@dc/shared';
import type { AppointmentRecord, ClientRecord, SessionRecord } from '../local/entities';
import { formatAppointmentClient } from '../features/calendar/calendar-utils';
import { currentYearMonth, shiftYearMonth } from './financial';

export const REPORT_MONTHS = 12;
export const CANCELLATION_WINDOW_DAYS = 90;
export const UPCOMING_DAYS = 7;

export interface RevenueMonth {
  yearMonth: string;
  cash: number;
  card: number;
  transfer: number;
  unspecified: number;
  total: number;
}

export interface UpcomingAppointment {
  appointmentId: string;
  clientId: string;
  clientLabel: string;
  date: string;
  startTime: string;
}

export interface PracticeReport {
  byStatus: Record<ClientStatus, number>;
  sessionsThisMonth: number;
  cancelled: number;
  noShow: number;
  /** Past occurrences in the window; the rate is null when there were none (no 0/0). */
  windowOccurrences: number;
  cancellationRate: number | null;
  upcoming: UpcomingAppointment[];
  sessionsByMonth: { yearMonth: string; count: number }[];
  revenueByMonth: RevenueMonth[];
  revenueByMethod: Omit<RevenueMonth, 'yearMonth'>;
}

export function computePracticeReport(
  clients: readonly ClientRecord[],
  sessions: readonly SessionRecord[],
  appointments: readonly AppointmentRecord[],
  todayIso: string,
): PracticeReport {
  const byStatus: Record<ClientStatus, number> = { activ: 0, pauza: 0, incheiat: 0 };
  const clientById = new Map<string, ClientRecord>();
  for (const c of clients) {
    byStatus[c.data.status] += 1;
    clientById.set(c.id, c);
  }

  const thisMonth = currentYearMonth(todayIso);
  const months = Array.from({ length: REPORT_MONTHS }, (_, i) =>
    shiftYearMonth(thisMonth, i - (REPORT_MONTHS - 1)),
  );
  const monthIndex = new Map(months.map((m, i) => [m, i]));
  const sessionsByMonth = months.map((yearMonth) => ({ yearMonth, count: 0 }));
  const revenueByMonth: RevenueMonth[] = months.map((yearMonth) => ({
    yearMonth,
    cash: 0,
    card: 0,
    transfer: 0,
    unspecified: 0,
    total: 0,
  }));
  const revenueByMethod = { cash: 0, card: 0, transfer: 0, unspecified: 0, total: 0 };
  let sessionsThisMonth = 0;

  for (const s of sessions) {
    if (!clientById.has(s.data.clientId)) continue;
    const ym = s.data.date.slice(0, 7);
    if (ym === thisMonth) sessionsThisMonth += 1;
    const index = monthIndex.get(ym);
    if (index === undefined) continue;
    const month = sessionsByMonth[index];
    const revenue = revenueByMonth[index];
    if (!month || !revenue) continue;
    month.count += 1;
    if (s.data.paymentStatus !== 'platita') continue;
    const key = s.data.paymentMethod ?? 'unspecified';
    revenue[key] += s.data.paymentAmount;
    revenue.total += s.data.paymentAmount;
    revenueByMethod[key] += s.data.paymentAmount;
    revenueByMethod.total += s.data.paymentAmount;
  }

  const windowStart = addDaysIso(todayIso, -(CANCELLATION_WINDOW_DAYS - 1));
  const upcomingEnd = addDaysIso(todayIso, UPCOMING_DAYS - 1);
  let cancelled = 0;
  let noShow = 0;
  let windowOccurrences = 0;
  const upcoming: UpcomingAppointment[] = [];
  for (const appt of appointments) {
    const client = clientById.get(appt.data.clientId);
    if (!client) continue;
    for (const occ of expandAppointmentOccurrences(appt.id, appt.data, windowStart, todayIso)) {
      windowOccurrences += 1;
      if (occ.status === 'anulata') cancelled += 1;
      if (occ.status === 'neprezentare') noShow += 1;
    }
    for (const occ of expandAppointmentOccurrences(appt.id, appt.data, todayIso, upcomingEnd)) {
      if (occ.status === 'anulata' || occ.status === 'neprezentare') continue;
      upcoming.push({
        appointmentId: appt.id,
        clientId: client.id,
        clientLabel: formatAppointmentClient(client),
        date: occ.effectiveDate,
        startTime: occ.startTime,
      });
    }
  }
  upcoming.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.startTime.localeCompare(b.startTime) ||
      a.appointmentId.localeCompare(b.appointmentId),
  );

  return {
    byStatus,
    sessionsThisMonth,
    cancelled,
    noShow,
    windowOccurrences,
    cancellationRate: windowOccurrences === 0 ? null : (cancelled + noShow) / windowOccurrences,
    upcoming,
    sessionsByMonth,
    revenueByMonth,
    revenueByMethod,
  };
}

const SHORT_MONTHS = [
  'ian',
  'feb',
  'mar',
  'apr',
  'mai',
  'iun',
  'iul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
] as const;

export function shortMonthLabel(yearMonth: string): string {
  return SHORT_MONTHS[Number(yearMonth.slice(5, 7)) - 1] ?? yearMonth;
}

export function longMonthLabel(yearMonth: string): string {
  return shortMonthLabel(yearMonth) + ' ' + yearMonth.slice(0, 4);
}
