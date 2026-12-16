import { Link, useNavigate } from 'react-router';
import { formatDossierNumber } from '@dc/shared';
import type { ClientRecord } from '../../local/entities';
import { fmtCount, t } from '../../text/ro';
import { Icon } from '../../ui';
import { appointmentCaption } from './library-utils';

export interface ClientTableProps {
  next: ReadonlyMap<string, string>;
  today: string;
  clients: readonly ClientRecord[];
  sessionCounts: ReadonlyMap<string, number>;
  selectedClientId?: string;
  onTogglePin: (client: ClientRecord) => void;
}

export function ClientTable({
  next,
  today,
  clients,
  sessionCounts,
  selectedClientId,
  onTogglePin,
}: ClientTableProps) {
  const navigate = useNavigate();

  return (
    <div className="dc-client-table-wrap" data-testid="client-table">
      <table className="dc-client-table">
        <thead>
          <tr>
            <th scope="col">{t.library.columns.number}</th>
            <th scope="col">Client</th>
            <th scope="col">{t.library.columns.status}</th>
            <th scope="col">{t.library.columns.sessions}</th>
            <th scope="col">Programare</th>
            <th scope="col" className="dc-table-num">
              {t.library.columns.fee}
            </th>
            <th scope="col" className="dc-table-pin-col">
              <span className="sr-only">{t.library.columns.pin}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {clients.map((client) => {
            const count = sessionCounts.get(client.id) ?? 0;
            const isSelected = selectedClientId === client.id;
            const isClosed = client.data.status === 'incheiat';
            const statusLabel = t.library.status[client.data.status];
            const rowClass = isClosed ? 'dc-client-row dc-client-row-closed' : 'dc-client-row';
            const pinAriaLabel = `${client.data.pinned ? t.library.unpinAction : t.library.pinAction} ${client.data.code}`;

            return (
              <tr
                key={client.id}
                className={rowClass}
                data-status={client.data.status}
                data-selected={isSelected ? 'true' : undefined}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.closest('a, button')) return;
                  void navigate(`/biblioteca/${client.id}`);
                }}
              >
                <td className="dc-table-cell-number">
                  {client.data.numberProvisional ? (
                    <span className="dc-badge-provisional" title={t.library.provisionalHint}>
                      {t.library.provisional}
                    </span>
                  ) : (
                    <span className="dc-table-mono">{formatDossierNumber(client.data.number)}</span>
                  )}
                </td>
                <td className="dc-table-cell-code">
                  <Link
                    to={`/biblioteca/${client.id}`}
                    className="dc-table-code-link"
                    aria-current={isSelected ? 'page' : undefined}
                  >
                    <span className="dc-table-code">{client.data.code}</span>

                    {client.data.displayName?.trim() && (
                      <span className="dc-table-name" title={client.data.displayName}>
                        {client.data.displayName}
                      </span>
                    )}
                  </Link>
                </td>
                <td className="dc-table-cell-status">
                  <span className="dc-status-pill" data-status={client.data.status}>
                    <span className="dc-status-dot" aria-hidden="true" />
                    <span>{statusLabel}</span>
                  </span>
                  {client.data.supervision ? (
                    <span className="dc-supervision-badge">{t.supervision.dossierBadge}</span>
                  ) : null}
                </td>
                <td className="dc-table-cell-sessions">
                  <span className="tabular-nums">{fmtCount(count, 'ședință', 'ședințe')}</span>
                </td>
                <td className="dc-table-cell-frequency">
                  {appointmentCaption(next.get(client.id), today) || '—'}
                </td>
                <td className="dc-table-cell-fee dc-table-num">
                  <span className="dc-table-mono">{`${client.data.fee} ${t.library.currency}`}</span>
                </td>
                <td className="dc-table-cell-pin">
                  <button
                    type="button"
                    className="dc-pin-btn"
                    data-pinned={String(client.data.pinned)}
                    aria-pressed={client.data.pinned}
                    aria-label={pinAriaLabel}
                    title={pinAriaLabel}
                    onClick={(e) => {
                      e.stopPropagation();
                      onTogglePin(client);
                    }}
                  >
                    <Icon name={client.data.pinned ? 'pinFilled' : 'pin'} className="dc-icon-sm" />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
