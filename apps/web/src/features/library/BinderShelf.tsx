import { Link } from 'react-router';
import { formatDossierNumber } from '@dc/shared';
import type { ClientRecord } from '../../local/entities';
import { fmtCount, t } from '../../text/ro';
import { Icon } from '../../ui';
import './shelf.css';

export interface BinderShelfProps {
  clients: readonly ClientRecord[];
  sessionCounts: ReadonlyMap<string, number>;
  selectedClientId?: string;
}

export function BinderShelf({ clients, sessionCounts, selectedClientId }: BinderShelfProps) {
  return (
    <div className="dc-shelf" data-testid="binder-shelf">
      <ul className="dc-shelf-grid">
        {clients.map((client) => {
          const count = sessionCounts.get(client.id) ?? 0;
          const isSelected = selectedClientId === client.id;
          const isClosed = client.data.status === 'incheiat';
          const statusLabel = t.library.status[client.data.status];
          const sessions = fmtCount(count, 'ședință', 'ședințe');
          const binderClass = isClosed ? 'dc-binder dc-binder-closed' : 'dc-binder';

          return (
            <li key={client.id} className="dc-shelf-slot">
              <Link
                to={`/biblioteca/${client.id}`}
                className={binderClass}
                title={sessions}
                data-status={client.data.status}
                data-pinned={String(client.data.pinned)}
                aria-current={isSelected ? 'page' : undefined}
              >
                <span className="dc-binder-tab" aria-hidden="true" />
                {client.data.pinned ? (
                  <span
                    className="dc-binder-ribbon"
                    role="img"
                    aria-label={t.library.pinnedBadgeAria}
                    title={t.library.pinnedBadgeAria}
                  />
                ) : null}

                <div className="dc-binder-plate">
                  <span className="dc-binder-code">{client.data.code}</span>
                  {client.data.numberProvisional ? (
                    <span className="dc-badge-provisional" title={t.library.provisionalHint}>
                      {t.library.provisional}
                    </span>
                  ) : (
                    <span className="dc-binder-number">
                      {`${t.library.dossierPrefix} ${formatDossierNumber(client.data.number)}`}
                    </span>
                  )}
                </div>

                <div className="dc-binder-meta">
                  <span className="dc-status-pill" data-status={client.data.status}>
                    <span className="dc-status-dot" aria-hidden="true" />
                    <span>{statusLabel}</span>
                  </span>
                  <span className="sr-only">{sessions}</span>
                  {client.data.supervision ? (
                    <span className="dc-binder-flag" title={t.supervision.dossierBadge}>
                      <Icon name="flag" className="dc-icon-sm" />
                      <span className="sr-only">{t.supervision.dossierBadge}</span>
                    </span>
                  ) : null}
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
