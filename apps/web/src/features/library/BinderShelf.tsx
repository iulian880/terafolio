import { memo } from 'react';
import { Link } from 'react-router';
import type { ClientRecord } from '../../local/entities';
import { fmtCount, t } from '../../text/ro';
import { markFolder } from '../../shell/route-motion';
import { Icon } from '../../ui';
import { useShelfMove } from './useShelfMove';
import { appointmentCaption, clothOf } from './library-utils';
import './shelf.css';

export interface BinderShelfProps {
  clients: readonly ClientRecord[];
  sessionCounts: ReadonlyMap<string, number>;
  selectedClientId?: string;
  move: (from: string, to: string) => void;
  today: string;
  next: ReadonlyMap<string, string>;
  /** Any next appointment, not only one from today. */
  showNext: boolean;
  drafts: ReadonlySet<string>;
}

export const BinderShelf = memo(function BinderShelf({
  clients,
  sessionCounts,
  selectedClientId,
  move,
  today,
  next,
  showNext,
  drafts,
}: BinderShelfProps) {
  const { grid, held, over, cancel, announcement, click, keyboard } = useShelfMove(clients, move);
  return (
    <div className="tf-shelf" data-testid="binder-shelf">
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {held && (
        <div className="tf-move-hint">
          <span role="status">Alege noua poziție</span>
          <button type="button" onClick={cancel}>
            Anulează
          </button>
        </div>
      )}
      <ul ref={grid} className="tf-shelf-grid">
        {clients.map((client) => {
          const count = sessionCounts.get(client.id) ?? 0;
          const isSelected = selectedClientId === client.id;
          const isClosed = client.data.status === 'incheiat';
          const statusLabel = t.library.status[client.data.status];
          const sessions = fmtCount(count, 'ședință', 'ședințe');
          const name = client.data.displayName?.trim();
          const upcoming = next.get(client.id);
          const when =
            showNext || upcoming?.startsWith(today) ? appointmentCaption(upcoming, today) : '';
          const caption = when || (drafts.has(client.id) ? 'De finalizat' : '');
          const binderClass = isClosed ? 'tf-binder tf-binder-closed' : 'tf-binder';

          return (
            <li key={client.id} data-slot={client.id} className="tf-shelf-slot">
              <Link
                draggable={false}
                data-held={held === client.id}
                data-over={over === client.id && held !== client.id}
                aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Space"
                onClick={(e) => {
                  markFolder(e.currentTarget);
                  click(e, client.id);
                }}
                onKeyDown={(e) => keyboard(e, client.id)}
                onContextMenu={(e) => {
                  if (held) e.preventDefault();
                }}
                to={`/biblioteca/${client.id}`}
                className={binderClass}
                data-folder={client.data.folderColor}
                data-cloth={clothOf(client.data)}
                title={name ? name + ' · ' + sessions : sessions}
                data-status={client.data.status}
                data-pinned={String(client.data.pinned)}
                aria-current={isSelected ? 'page' : undefined}
              >
                <span className="tf-binder-tab" aria-hidden="true" />
                {client.data.pinned ? (
                  <span
                    className="tf-binder-ribbon"
                    role="img"
                    aria-label={t.library.pinnedBadgeAria}
                    title={t.library.pinnedBadgeAria}
                  />
                ) : null}

                <div className="tf-binder-plate">
                  <span className="tf-binder-code">{client.data.code}</span>
                  {name && <span className="tf-binder-name">{name}</span>}
                  {client.data.numberProvisional && (
                    <span className="tf-badge-provisional" title={t.library.provisionalHint}>
                      {t.library.provisional}
                    </span>
                  )}
                </div>

                <div className="tf-binder-meta">
                  <span
                    className="tf-status-pill"
                    data-status={client.data.status}
                    data-note={when ? 'next' : caption ? 'draft' : undefined}
                  >
                    <span className="tf-status-dot" aria-hidden="true" />
                    <span className={caption ? 'sr-only' : undefined}>{statusLabel}</span>
                    {caption && <span>{caption}</span>}
                  </span>
                  <span className="sr-only">{sessions}</span>
                  {client.data.supervision ? (
                    <span className="tf-binder-flag" title={t.supervision.dossierBadge}>
                      <Icon name="flag" className="tf-icon-sm" />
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
});
