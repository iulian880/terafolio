import { useMemo } from 'react';
import { computePracticeReport } from '../../lib/reports';
import {
  selectAllSessions,
  selectAppointments,
  selectClients,
  useEntities,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { t } from '../../text/ro';
import { money } from '../financial/CollectPayment';
import { MonthBarChart, type BarSeries } from './MonthBarChart';

const r = t.reports;
const revenueSeries: BarSeries[] = [
  { key: 'cash', label: t.financial.methods.cash, tone: 'cash' },
  { key: 'card', label: t.financial.methods.card, tone: 'card' },
  { key: 'transfer', label: t.financial.methods.transfer, tone: 'transfer' },
  { key: 'unspecified', label: t.financial.methods.unspecified, tone: 'unspecified' },
];
const sessionSeries: BarSeries[] = [
  { key: 'count', label: r.kpi.sessionsThisMonth, tone: 'sessions' },
];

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
      <dl className="figures">
        <div>
          <dt>{r.kpi.activeDossiers}</dt>
          <dd>
            <strong>{report.byStatus.activ}</strong>
          </dd>
          <dd>{r.activeDetail(report.byStatus.pauza, report.byStatus.incheiat)}</dd>
        </div>
        <div>
          <dt>{r.kpi.sessionsThisMonth}</dt>
          <dd>
            <strong>{report.sessionsThisMonth}</strong>
          </dd>
        </div>
        <div>
          <dt>{r.kpi.cancellationNoShowRate}</dt>
          <dd>
            <strong>{rate === null ? '—' : rate.toString().replace('.', ',') + '%'}</strong>
          </dd>
          <dd>
            {rate === null
              ? r.noRate
              : r.rateDetail(report.cancelled, report.noShow, report.windowOccurrences)}
          </dd>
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
    </div>
  );
}
