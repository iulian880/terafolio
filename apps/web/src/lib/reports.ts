import { addDaysIso, expandAppointmentOccurrences, type ClientStatus } from '@terafolio/shared';
import type { AppointmentRecord, ClientRecord, SessionRecord } from '../local/entities';
import { currentYearMonth, shiftYearMonth } from './financial';

export const REPORT_MONTHS = 12;
export const CANCELLATION_WINDOW_DAYS = 90;

export interface RevenueMonth {
  yearMonth: string;
  cash: number;
  card: number;
  transfer: number;
  unspecified: number;
  total: number;
}

export interface PracticeReport {
  byStatus: Record<ClientStatus, number>;
  sessionsThisMonth: number;
  cancelled: number;
  noShow: number;
  /** Past occurrences in the window; the rate is null when there were none (no 0/0). */
  windowOccurrences: number;
  cancellationRate: number | null;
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
  const known = new Set<string>();
  for (const c of clients) {
    byStatus[c.data.status] += 1;
    known.add(c.id);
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
    if (!known.has(s.data.clientId)) continue;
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
  let cancelled = 0;
  let noShow = 0;
  let windowOccurrences = 0;
  for (const appt of appointments) {
    if (!known.has(appt.data.clientId)) continue;
    for (const occ of expandAppointmentOccurrences(appt.id, appt.data, windowStart, todayIso)) {
      windowOccurrences += 1;
      if (occ.status === 'anulata') cancelled += 1;
      if (occ.status === 'neprezentare') noShow += 1;
    }
  }

  return {
    byStatus,
    sessionsThisMonth,
    cancelled,
    noShow,
    windowOccurrences,
    cancellationRate: windowOccurrences === 0 ? null : (cancelled + noShow) / windowOccurrences,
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
