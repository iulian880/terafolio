import { memo } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatDossierNumber } from '@terafolio/shared';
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

export const ClientTable = memo(function ClientTable({
  next,
  today,
  clients,
  sessionCounts,
  selectedClientId,
  onTogglePin,
}: ClientTableProps) {
  return (
    <div className="tf-client-table-wrap" data-testid="client-table">
      <table className="tf-client-table">
        <thead>
          <tr>
            <th scope="col">{t.library.columns.number}</th>
            <th scope="col">Client</th>
            <th scope="col">{t.library.columns.status}</th>
            <th scope="col">{t.library.columns.sessions}</th>
            <th scope="col">Programare</th>
            <th scope="col" className="tf-table-num">
              {t.library.columns.fee}
            </th>
            <th scope="col" className="tf-table-pin-col">
              <span className="sr-only">{t.library.columns.pin}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {clients.map((client) => (
            <ClientRow
              key={client.id}
              client={client}
              count={sessionCounts.get(client.id) ?? 0}
              isSelected={selectedClientId === client.id}
              when={appointmentCaption(next.get(client.id), today)}
              onTogglePin={onTogglePin}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
});

const ClientRow = memo(function ClientRow({
  client,
  count,
  isSelected,
  when,
  onTogglePin,
}: {
  client: ClientRecord;
  count: number;
  isSelected: boolean;
  when: string;
  onTogglePin: ClientTableProps['onTogglePin'];
}) {
  const navigate = useNavigate();
  const isClosed = client.data.status === 'incheiat';
  const statusLabel = t.library.status[client.data.status];
  const rowClass = isClosed ? 'tf-client-row tf-client-row-closed' : 'tf-client-row';
  const pinAriaLabel = `${client.data.pinned ? t.library.unpinAction : t.library.pinAction} ${client.data.code}`;

  return (
    <tr
      className={rowClass}
      data-folder={client.data.folderColor}
      data-status={client.data.status}
      data-selected={isSelected ? 'true' : undefined}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('a, button')) return;
        void navigate(`/biblioteca/${client.id}`);
      }}
    >
      <td className="tf-table-cell-number">
        {client.data.numberProvisional ? (
          <span className="tf-badge-provisional" title={t.library.provisionalHint}>
            {t.library.provisional}
          </span>
        ) : (
          <span className="tf-table-mono">{formatDossierNumber(client.data.number)}</span>
        )}
      </td>
      <td className="tf-table-cell-code">
        <Link
          to={`/biblioteca/${client.id}`}
          className="tf-table-code-link"
          aria-current={isSelected ? 'page' : undefined}
        >
          <span className="tf-table-code">{client.data.code}</span>

          {client.data.displayName?.trim() && (
            <span className="tf-table-name" title={client.data.displayName}>
              {client.data.displayName}
            </span>
          )}
        </Link>
      </td>
      <td className="tf-table-cell-status">
        <span className="tf-status-pill" data-status={client.data.status}>
          <span className="tf-status-dot" aria-hidden="true" />
          <span>{statusLabel}</span>
        </span>
        {client.data.supervision ? (
          <span className="tf-supervision-badge">{t.supervision.dossierBadge}</span>
        ) : null}
      </td>
      <td className="tf-table-cell-sessions">
        <span className="tabular-nums">{fmtCount(count, 'ședință', 'ședințe')}</span>
      </td>
      <td className="tf-table-cell-frequency">{when || '—'}</td>
      <td className="tf-table-cell-fee tf-table-num">
        {client.data.fee > 0 ? (
          <span className="tf-table-mono">{`${client.data.fee} ${t.library.currency}`}</span>
        ) : (
          <span className="muted">{t.financial.feeUnset}</span>
        )}
      </td>
      <td className="tf-table-cell-pin">
        <button
          type="button"
          className="tf-pin-btn"
          data-pinned={String(client.data.pinned)}
          aria-pressed={client.data.pinned}
          aria-label={pinAriaLabel}
          title={pinAriaLabel}
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin(client);
          }}
        >
          <Icon name={client.data.pinned ? 'pinFilled' : 'pin'} className="tf-icon-sm" />
        </button>
      </td>
    </tr>
  );
});
