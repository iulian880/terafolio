import { useMemo } from 'react';
import { Link } from 'react-router';
import { computePracticeReport } from '../../lib/reports';
import {
  selectAllSessions,
  selectAppointments,
  selectClients,
  useEntities,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { t } from '../../text/ro';
import { MonthBarChart, type BarSeries } from './MonthBarChart';

const r = t.reports;
const money = (n: number) => n.toLocaleString('ro-RO') + ' ' + t.library.currency;
const revenueSeries: BarSeries[] = [
  { key: 'cash', label: t.financial.methods.cash, tone: 'cash' },
  { key: 'card', label: t.financial.methods.card, tone: 'card' },
  { key: 'transfer', label: t.financial.methods.transfer, tone: 'transfer' },
  { key: 'unspecified', label: t.financial.methods.unspecified, tone: 'unspecified' },
];
const sessionSeries: BarSeries[] = [
  { key: 'count', label: r.kpi.sessionsThisMonth, tone: 'sessions' },
];
const displayDate = (iso: string) => iso.split('-').reverse().join('.');

export function DashboardScreen() {
  const records = useEntities((s) => s.records);
  const today = todayIsoDate();
  const report = useMemo(
    () =>
      computePracticeReport(
        selectClients({ records }),
        selectAllSessions({ records }),
        selectAppointments({ records }),
        today,
      ),
    [records, today],
  );
  const rate =
    report.cancellationRate === null ? null : Math.round(report.cancellationRate * 1000) / 10;

  return (
    <div className="dc-dashboard">
      <dl className="dc-kpi-grid">
        <div className="dc-kpi">
          <dt>{r.kpi.dossiersByStatus}</dt>
          <dd className="dc-kpi-value tabular-nums">
            {report.byStatus.activ} <small>{r.kpi.activeDossiers.toLowerCase()}</small>
          </dd>
          <dd className="dc-kpi-detail">
            {r.activeDetail(report.byStatus.pauza, report.byStatus.incheiat)}
          </dd>
        </div>
        <div className="dc-kpi">
          <dt>{r.kpi.sessionsThisMonth}</dt>
          <dd className="dc-kpi-value tabular-nums">{report.sessionsThisMonth}</dd>
        </div>
        <div className="dc-kpi">
          <dt>{r.kpi.cancellationNoShowRate}</dt>
          <dd className="dc-kpi-value tabular-nums">
            {rate === null ? '—' : rate.toString().replace('.', ',') + '%'}
          </dd>
          <dd className="dc-kpi-detail">
            {rate === null
              ? r.noRate
              : r.rateDetail(report.cancelled, report.noShow, report.windowOccurrences)}
          </dd>
        </div>
        <div className="dc-kpi">
          <dt>{r.kpi.upcomingAppointments}</dt>
          <dd className="dc-kpi-value tabular-nums">{report.upcoming.length}</dd>
        </div>
      </dl>

      <div className="dc-dashboard-charts">
        <MonthBarChart
          title={r.charts.sessions12Months}
          series={sessionSeries}
          months={report.sessionsByMonth.map((m) => ({
            yearMonth: m.yearMonth,
            values: { count: m.count },
          }))}
          format={r.sessionsUnit}
          emptyText={r.charts.empty}
        />
        <MonthBarChart
          title={r.charts.revenue12Months}
          subtitle={r.revenueTotal(money(report.revenueByMethod.total))}
          series={revenueSeries}
          months={report.revenueByMonth.map(({ yearMonth, cash, card, transfer, unspecified }) => ({
            yearMonth,
            values: { cash, card, transfer, unspecified },
          }))}
          format={money}
          emptyText={r.charts.empty}
        />
      </div>

      <section className="dc-dashboard-upcoming" aria-labelledby="dc-upcoming-title">
        <div className="dc-chart-header">
          <h3 id="dc-upcoming-title" className="dc-chart-title">
            {r.kpi.upcomingAppointments}
          </h3>
          <Link to="/calendar">{r.openCalendar}</Link>
        </div>
        {report.upcoming.length === 0 ? (
          <p className="muted">{r.kpi.upcomingEmpty}</p>
        ) : (
          <ul className="dc-upcoming-list">
            {report.upcoming.map((u) => (
              <li key={u.appointmentId + u.date}>
                <time dateTime={u.date + 'T' + u.startTime} className="tabular-nums">
                  {displayDate(u.date)} · {u.startTime}
                </time>
                <Link to={'/biblioteca/' + u.clientId}>{u.clientLabel}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
