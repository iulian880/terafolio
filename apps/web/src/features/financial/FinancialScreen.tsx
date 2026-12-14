import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  formatProtocolNumber,
  type PaymentMethod,
  type PaymentStatus,
} from '@dc/shared';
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
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { Button, Icon, toast } from '../../ui';
import { formatClientDisplay, formatRomanianMonthYear } from '../calendar/calendar-utils';
import './financial.css';

type StatusFilter = 'all' | PaymentStatus;

const f = t.financial;

const FILTER_OPTIONS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'all', label: f.filters.all },
  { value: 'neplatita', label: f.filters.neplatita },
  { value: 'platita', label: f.filters.platita },
  { value: 'pro_bono', label: f.filters.pro_bono },
];

const STATUS_OPTIONS: readonly { value: PaymentStatus; label: string }[] = [
  { value: 'platita', label: f.status.platita },
  { value: 'neplatita', label: f.status.neplatita },
  { value: 'pro_bono', label: f.status.pro_bono },
];

const METHOD_OPTIONS: readonly { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: f.methods.cash },
  { value: 'card', label: f.methods.card },
  { value: 'transfer', label: f.methods.transfer },
];

function formatDateRo(isoDate: string): string {
  return `${isoDate.slice(8, 10)}.${isoDate.slice(5, 7)}.${isoDate.slice(0, 4)}`;
}

export function FinancialScreen() {
  const thisMonth = currentYearMonth(todayIsoDate());
  const [yearMonth, setYearMonth] = useState<string>(thisMonth);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const records = useEntities((state) => state.records);

  const clientsById = useMemo(() => {
    const map = new Map<string, ClientRecord>();
    for (const client of selectClients({ records })) {
      if (client.deletedHlc === null) {
        map.set(client.id, client);
      }
    }
    return map;
  }, [records]);

  const sessions = useMemo(() => selectAllSessions({ records }), [records]);

  const summary = useMemo(
    () => computeMonthlySummary(sessions, clientsById, yearMonth),
    [sessions, clientsById, yearMonth],
  );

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

  function handleQuickMarkPaid(row: FinancialRow) {
    if (!vault.isUnlocked()) return;
    useEntities.getState().put('session', row.sessionId, {
      paymentStatus: 'platita',
      paymentMethod: row.paymentMethod ?? 'cash',
    });
    toast(f.toasts.updated, { tone: 'success' });
  }

  function handleStatusChange(row: FinancialRow, nextStatus: PaymentStatus) {
    if (!vault.isUnlocked()) return;
    if (nextStatus === 'platita') {
      useEntities.getState().put('session', row.sessionId, {
        paymentStatus: 'platita',
        paymentMethod: row.paymentMethod ?? 'cash',
      });
    } else {
      useEntities.getState().put('session', row.sessionId, {
        paymentStatus: nextStatus,
        paymentMethod: null,
      });
    }
    toast(f.toasts.updated, { tone: 'success' });
  }

  function handleMethodChange(row: FinancialRow, nextMethod: PaymentMethod) {
    if (!vault.isUnlocked()) return;
    useEntities.getState().put('session', row.sessionId, {
      paymentMethod: nextMethod,
    });
    toast(f.toasts.updated, { tone: 'success' });
  }

  return (
    <WorkspaceShell>
      <section className="dc-financial" aria-label={f.title}>
        <header className="dc-financial-header">
          <div className="dc-financial-title-block">
            <h1>{f.title}</h1>
            <p className="muted">{f.subtitle}</p>
          </div>
          <div className="dc-financial-export-actions">
            <Button variant="primary" size="sm" onPress={handleExportMonth}>
              <Icon name="download" />
              {f.exportCsvMonth}
            </Button>
            <Button variant="secondary" size="sm" onPress={handleExportAll}>
              <Icon name="download" />
              {f.exportCsvAll}
            </Button>
          </div>
        </header>

        <div className="dc-financial-month-bar">
          <div className="dc-financial-month-nav">
            <Button
              variant="secondary"
              size="sm"
              aria-label={f.prevMonth}
              onPress={() => setYearMonth((prev) => shiftYearMonth(prev, -1))}
            >
              <Icon name="chevronLeft" />
            </Button>
            <h2 className="dc-financial-month-label">{monthLabel}</h2>
            <Button
              variant="secondary"
              size="sm"
              aria-label={f.nextMonth}
              onPress={() => setYearMonth((prev) => shiftYearMonth(prev, 1))}
            >
              <Icon name="chevronRight" />
            </Button>
          </div>
          {!isCurrentMonth && (
            <Button
              variant="secondary"
              size="sm"
              onPress={() => setYearMonth(thisMonth)}
            >
              {f.periods.currentMonth}
            </Button>
          )}
        </div>

        <section className="dc-financial-kpis" aria-label={monthLabel}>
          <article className="dc-financial-kpi" data-kpi="paid">
            <span className="dc-financial-kpi-label">{f.kpi.collected}</span>
            <strong className="dc-financial-kpi-value">
              {summary.paidTotal} {t.library.currency}
            </strong>
            <span className="dc-financial-kpi-sub">
              {f.kpi.sessionsCount(summary.paidCount)}
            </span>
          </article>

          <article
            className="dc-financial-kpi"
            data-kpi="unpaid"
            data-has-unpaid={summary.unpaidTotal > 0 ? 'true' : 'false'}
          >
            <span className="dc-financial-kpi-label">{f.kpi.unpaid}</span>
            <strong className="dc-financial-kpi-value">
              {summary.unpaidTotal} {t.library.currency}
            </strong>
            <span className="dc-financial-kpi-sub">
              {f.kpi.sessionsCount(summary.unpaidCount)}
            </span>
          </article>

          <article className="dc-financial-kpi" data-kpi="pro-bono">
            <span className="dc-financial-kpi-label">{f.kpi.proBono}</span>
            <strong className="dc-financial-kpi-value">
              {f.kpi.sessionsCount(summary.proBonoCount)}
            </strong>
            <span className="dc-financial-kpi-sub">0 {t.library.currency}</span>
          </article>

          <article className="dc-financial-kpi dc-financial-kpi-methods" data-kpi="methods">
            <span className="dc-financial-kpi-label">{f.breakdownTitle}</span>
            <dl className="dc-financial-methods-list">
              <div className="dc-financial-method-row">
                <dt>{f.methods.cash}</dt>
                <dd>
                  <span>
                    {summary.byMethod.cash.amount} {t.library.currency}
                  </span>
                  <small>({summary.byMethod.cash.count})</small>
                </dd>
              </div>
              <div className="dc-financial-method-row">
                <dt>{f.methods.card}</dt>
                <dd>
                  <span>
                    {summary.byMethod.card.amount} {t.library.currency}
                  </span>
                  <small>({summary.byMethod.card.count})</small>
                </dd>
              </div>
              <div className="dc-financial-method-row">
                <dt>{f.methods.transfer}</dt>
                <dd>
                  <span>
                    {summary.byMethod.transfer.amount} {t.library.currency}
                  </span>
                  <small>({summary.byMethod.transfer.count})</small>
                </dd>
              </div>
              {summary.byMethod.unspecified.count > 0 && (
                <div className="dc-financial-method-row">
                  <dt>{f.methods.unspecified}</dt>
                  <dd>
                    <span>
                      {summary.byMethod.unspecified.amount} {t.library.currency}
                    </span>
                    <small>({summary.byMethod.unspecified.count})</small>
                  </dd>
                </div>
              )}
            </dl>
          </article>
        </section>

        <div className="dc-financial-filters" role="group" aria-label={f.filterStatus}>
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="dc-financial-filter-chip"
              aria-pressed={statusFilter === opt.value}
              onClick={() => setStatusFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {summary.rows.length === 0 ? (
          <div className="dc-financial-empty dc-page-card">
            <h2>{f.emptyTitle}</h2>
            <p className="muted">{f.emptyDescription}</p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="dc-financial-empty dc-page-card">
            <h2>{f.emptyFilteredTitle}</h2>
            <p className="muted">{f.emptyFilteredDescription}</p>
            <Button variant="secondary" size="sm" onPress={() => setStatusFilter('all')}>
              {f.resetFilters}
            </Button>
          </div>
        ) : (
          <div className="dc-financial-ledger">
            <table className="dc-financial-table">
              <thead>
                <tr>
                  <th scope="col">{f.columns.date}</th>
                  <th scope="col">{f.columns.dossier}</th>
                  <th scope="col">{f.columns.protocol}</th>
                  <th scope="col">{f.columns.amount}</th>
                  <th scope="col">{f.columns.status}</th>
                  <th scope="col">{f.columns.actions}</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const dateFormatted = formatDateRo(row.date);
                  const client = clientsById.get(row.clientId);
                  const protocolText = row.protocolProvisional
                    ? t.library.provisional
                    : t.dossier.sessions.protocolLabel(formatProtocolNumber(row.protocolNo));
                  const displayAmount = row.paymentStatus === 'pro_bono' ? 0 : row.paymentAmount;

                  return (
                    <tr key={row.sessionId} className="dc-financial-row">
                      <td className="dc-financial-cell-date" data-label={f.columns.date}>
                        <span className="dc-financial-mono">{dateFormatted}</span>
                      </td>
                      <td className="dc-financial-cell-dossier" data-label={f.columns.dossier}>
                        <Link
                          to={`/biblioteca/${row.clientId}`}
                          className="dc-financial-link dc-financial-mono"
                        >
                          {formatClientDisplay(client)}
                        </Link>
                      </td>
                      <td className="dc-financial-cell-protocol" data-label={f.columns.protocol}>
                        <Link
                          to={`/protocoale/${row.sessionId}`}
                          className="dc-financial-link"
                        >
                          {protocolText}
                        </Link>
                      </td>
                      <td className="dc-financial-cell-amount" data-label={f.columns.amount}>
                        <span className="dc-financial-mono">
                          {displayAmount} {t.library.currency}
                        </span>
                      </td>
                      <td className="dc-financial-cell-status" data-label={f.columns.status}>
                        <span
                          className="dc-financial-badge"
                          data-payment-status={row.paymentStatus}
                        >
                          {f.status[row.paymentStatus]}
                        </span>
                      </td>
                      <td className="dc-financial-cell-actions" data-label={f.columns.actions}>
                        <div className="dc-financial-row-controls">
                          {row.paymentStatus !== 'platita' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onPress={() => handleQuickMarkPaid(row)}
                            >
                              {f.quickMark.markPaid}
                            </Button>
                          )}
                          <select
                            className="dc-financial-select"
                            aria-label={`${f.fields.status} ${dateFormatted}`}
                            value={row.paymentStatus}
                            onChange={(event) =>
                              handleStatusChange(row, event.target.value as PaymentStatus)
                            }
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          {row.paymentStatus === 'platita' && (
                            <select
                              className="dc-financial-select"
                              aria-label={`${f.fields.method} ${dateFormatted}`}
                              value={row.paymentMethod ?? ''}
                              onChange={(event) =>
                                handleMethodChange(row, event.target.value as PaymentMethod)
                              }
                            >
                              {row.paymentMethod === null && (
                                <option value="" disabled>
                                  {f.methods.unspecified}
                                </option>
                              )}
                              {METHOD_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </WorkspaceShell>
  );
}
