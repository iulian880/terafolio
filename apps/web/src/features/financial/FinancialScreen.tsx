import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { formatProtocolNumber, type PaymentMethod, type PaymentStatus } from '@terafolio/shared';
import { downloadBlob } from '../../lib/download';
import {
  buildFinancialCsv,
  computeMonthlySummary,
  currentYearMonth,
  financialCsvFilename,
  shiftYearMonth,
  type FinancialRow,
} from '../../lib/financial';
import {
  selectAllSessions,
  selectClients,
  selectReceipts,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { activeReceipt } from '../../local/receipts';
import { vault } from '../../local/vault';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { t } from '../../text/ro';
import { Button, Icon, toast } from '../../ui';
import { AppointmentClient } from '../calendar/AppointmentCard';
import { formatRomanianMonthYear } from '../calendar/calendar-utils';
import { CollectPayment, money, unpaidSessions } from './CollectPayment';
import { ReceiptButton, ReceiptRegister } from './Receipts';
import './financial.css';

type StatusFilter = 'all' | PaymentStatus;

const f = t.financial;

const FILTER_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'all', label: f.filters.all },
  { value: 'neplatita', label: f.filters.neplatita },
  { value: 'platita', label: f.filters.platita },
  { value: 'pro_bono', label: f.filters.pro_bono },
];

const METHODS = ['cash', 'card', 'transfer'] as const satisfies readonly PaymentMethod[];
const STATUSES = ['platita', 'neplatita', 'pro_bono'] as const satisfies readonly PaymentStatus[];

function formatDateRo(isoDate: string): string {
  return `${isoDate.slice(8, 10)}.${isoDate.slice(5, 7)}.${isoDate.slice(0, 4)}`;
}

export function FinancialScreen() {
  const thisMonth = currentYearMonth(todayIsoDate());
  const [yearMonth, setYearMonth] = useState<string>(thisMonth);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const records = useEntities((state) => state.records);
  const hidden = useNamesHidden();

  const clientsById = useMemo(() => {
    const map = new Map<string, ClientRecord>();
    for (const client of selectClients({ records })) {
      if (client.deletedHlc === null) {
        map.set(client.id, visibleClient(client, hidden));
      }
    }
    return map;
  }, [records, hidden]);

  const sessions = useMemo(() => selectAllSessions({ records }), [records]);

  const receipts = useMemo(() => selectReceipts({ records }), [records]);

  const summary = useMemo(
    () => computeMonthlySummary(sessions, clientsById, yearMonth),
    [sessions, clientsById, yearMonth],
  );

  // The same rule as in Astăzi and in the dossier, so the sums always agree.
  const owed = useMemo(
    () =>
      unpaidSessions(sessions).filter(
        ({ data }) => data.date.startsWith(yearMonth) && clientsById.has(data.clientId),
      ),
    [sessions, clientsById, yearMonth],
  );
  const owedTotal = owed.reduce((sum, s) => sum + s.data.paymentAmount, 0);

  const filteredRows = useMemo(() => {
    if (statusFilter === 'all') return summary.rows;
    return summary.rows.filter((row) => row.paymentStatus === statusFilter);
  }, [summary.rows, statusFilter]);

  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  const monthLabel = formatRomanianMonthYear(year, month);
  const isCurrentMonth = yearMonth === thisMonth;

  function handleExportMonth() {
    if (!vault.isUnlocked()) return;
    const csv = buildFinancialCsv(sessions, clientsById, { yearMonth });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, financialCsvFilename({ yearMonth }));
    toast(f.exportCsvSuccess, { tone: 'success' });
  }

  function handleExportAll() {
    if (!vault.isUnlocked()) return;
    const csv = buildFinancialCsv(sessions, clientsById);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, financialCsvFilename());
    toast(f.exportCsvSuccess, { tone: 'success' });
  }

  /** One control holds both the status and the method: "Plătită · Card", "Neplătită", "Pro bono". */
  function handleStateChange(row: FinancialRow, next: string) {
    if (!vault.isUnlocked()) return;
    const method = METHODS.find((m) => m === next);
    const status = STATUSES.find((s) => s === next);
    useEntities
      .getState()
      .put(
        'session',
        row.sessionId,
        method
          ? { paymentStatus: 'platita', paymentMethod: method }
          : { paymentStatus: status ?? 'neplatita', paymentMethod: null },
      );
    toast(f.toasts.updated, { tone: 'success' });
  }

  return (
    <section className="tf-financial" aria-label={f.title}>
      <div className="tf-financial-bar">
        <div className="period-nav">
          <h2>{monthLabel}</h2>
          <button
            type="button"
            className="step-btn"
            aria-label={f.prevMonth}
            onClick={() => setYearMonth((prev) => shiftYearMonth(prev, -1))}
          >
            <Icon name="chevronLeft" className="tf-icon-sm" />
          </button>
          {!isCurrentMonth && (
            <button type="button" className="step-btn" onClick={() => setYearMonth(thisMonth)}>
              {f.periods.currentMonth}
            </button>
          )}
          <button
            type="button"
            className="step-btn"
            aria-label={f.nextMonth}
            onClick={() => setYearMonth((prev) => shiftYearMonth(prev, 1))}
          >
            <Icon name="chevronRight" className="tf-icon-sm" />
          </button>
        </div>
        <div className="segments" data-glide="payments" role="group" aria-label={f.filterStatus}>
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={statusFilter === opt.value}
              onClick={() => setStatusFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <dl className="figures tf-financial-kpis" aria-label={monthLabel}>
        <div data-kpi="paid">
          <dt>{f.kpi.collected}</dt>
          <dd>
            <strong>{money(summary.paidTotal)}</strong>
          </dd>
          <dd>{f.kpi.sessionsCount(summary.paidCount)}</dd>
        </div>
        <div data-kpi="unpaid" data-attention={owedTotal > 0 || undefined}>
          <dt>{f.kpi.unpaid}</dt>
          <dd>
            <strong>{money(owedTotal)}</strong>
          </dd>
          <dd>{f.kpi.sessionsCount(owed.length)}</dd>
        </div>
        {summary.proBonoCount > 0 && (
          <div data-kpi="pro-bono">
            <dt>{f.kpi.proBono}</dt>
            <dd>
              <strong>{summary.proBonoCount}</strong>
            </dd>
            <dd>{summary.proBonoCount === 1 ? 'ședință' : 'ședințe'}</dd>
          </div>
        )}
        <div data-kpi="methods">
          <dt>{f.breakdownTitle}</dt>
          {([...METHODS, 'unspecified'] as const)
            .filter((m) => m !== 'unspecified' || summary.byMethod.unspecified.count > 0)
            .map((m) => (
              <dd key={m} className="tf-financial-method-row">
                <span>{f.methods[m]}</span> <span>{money(summary.byMethod[m].amount)}</span>
              </dd>
            ))}
        </div>
      </dl>

      {summary.rows.length === 0 ? (
        <div className="tf-financial-empty">
          <h3>{f.emptyTitle}</h3>
          <p className="muted">{f.emptyDescription}</p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="tf-financial-empty">
          <h3>{f.emptyFilteredTitle}</h3>
          <Button variant="secondary" onPress={() => setStatusFilter('all')}>
            {f.resetFilters}
          </Button>
        </div>
      ) : (
        <table className="tf-financial-table">
          <thead>
            <tr>
              <th scope="col">{f.columns.date}</th>
              <th scope="col">{f.columns.dossier}</th>
              <th scope="col">{f.columns.protocol}</th>
              <th scope="col">{f.columns.amount}</th>
              <th scope="col">{f.columns.status}</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => {
              const date = formatDateRo(row.date);
              const client = clientsById.get(row.clientId);
              const protocol = row.protocolProvisional
                ? t.library.provisional
                : t.dossier.sessions.protocolLabel(formatProtocolNumber(row.protocolNo));
              const amount = row.paymentStatus === 'pro_bono' ? 0 : row.paymentAmount;
              const unpaid = row.paymentStatus === 'neplatita';
              const collectable = owed.find((s) => s.id === row.sessionId);
              const receipt = activeReceipt(receipts, row.sessionId);
              const session =
                receipt ||
                (row.paymentStatus === 'platita' && row.paymentMethod === 'cash' && amount > 0)
                  ? sessions.find((s) => s.id === row.sessionId)
                  : undefined;

              return (
                <tr key={row.sessionId} className="tf-financial-row">
                  <td className="cell-date">
                    <time dateTime={row.date}>{date}</time>
                  </td>
                  <td className="cell-dossier">
                    <Link to={`/biblioteca/${row.clientId}`}>
                      <AppointmentClient client={client} />
                    </Link>
                  </td>
                  <td className="cell-protocol">
                    <Link to={`/protocoale/${row.sessionId}`}>{protocol}</Link>
                  </td>
                  <td className="cell-amount">
                    {unpaid && amount === 0 ? (
                      <span className="muted">{f.feeUnset}</span>
                    ) : (
                      money(amount)
                    )}
                  </td>
                  <td className="cell-status">
                    <div>
                      <span className="payment-state" data-payment-status={row.paymentStatus}>
                        <select
                          aria-label={`${f.fields.status} ${date} ${protocol}`}
                          value={
                            row.paymentStatus === 'platita'
                              ? (row.paymentMethod ?? 'platita')
                              : row.paymentStatus
                          }
                          onChange={(event) => handleStateChange(row, event.target.value)}
                        >
                          <option value="neplatita">{f.status.neplatita}</option>
                          {row.paymentStatus === 'platita' && row.paymentMethod === null && (
                            <option value="platita">{f.status.platita}</option>
                          )}
                          {METHODS.map((m) => (
                            <option key={m} value={m}>
                              {f.status.platita} · {f.methods[m]}
                            </option>
                          ))}
                          <option value="pro_bono">{f.status.pro_bono}</option>
                        </select>
                        <Icon name="chevronRight" className="tf-icon-sm" />
                      </span>
                      {collectable && <CollectPayment session={collectable} label={protocol} />}
                      {session && (
                        <ReceiptButton session={session} receipt={receipt} label={protocol} />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <ReceiptRegister yearMonth={yearMonth} />

      <footer className="tf-financial-export">
        <Button variant="ghost" onPress={handleExportMonth}>
          <Icon name="download" />
          {f.exportCsvMonth}
        </Button>
        <Button variant="ghost" onPress={handleExportAll}>
          <Icon name="download" />
          {f.exportCsvAll}
        </Button>
      </footer>
    </section>
  );
}
