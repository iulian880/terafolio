import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatProtocolNumber, sessionPreview, type SessionData } from '@dc/shared';
import type { SessionRecord } from '../../local/entities';
import { t } from '../../text/ro';

const copy = t.dossier.sessions;
function displayDate(iso: string) {
  return iso.split('-').reverse().join('.');
}

function formatPaymentBadge(data: SessionData): string {
  if (data.paymentStatus === 'pro_bono') {
    return t.financial.status.pro_bono;
  }
  if (data.paymentStatus === 'platita') {
    const base = `${t.financial.status.platita} · ${data.paymentAmount} ${t.library.currency}`;
    return data.paymentMethod !== null
      ? `${base} · ${t.financial.methods[data.paymentMethod]}`
      : base;
  }
  if (data.paymentAmount === 0)
    return `${t.financial.status.neplatita} · ${t.financial.feeUnset.toLowerCase()}`;
  return `${t.financial.status.neplatita} · ${data.paymentAmount} ${t.library.currency}`;
}

export function SessionsTab({
  sessions,
  newSession,
}: {
  sessions: readonly SessionRecord[];
  newSession: ReactNode;
}) {
  if (!sessions.length)
    return (
      <div className="dc-dossier-empty">
        <p>Nicio ședință înregistrată încă</p>
        {newSession}
      </div>
    );
  const ordered = [...sessions].sort(
    (a, b) =>
      b.data.sessionNo - a.data.sessionNo || b.createdAt - a.createdAt || b.id.localeCompare(a.id),
  );
  return (
    <div className="dc-session-cards">
      {ordered.map(({ data, id, conflicts }) => {
        const preview = sessionPreview(data);
        return (
          <Link key={id} className="dc-session-card" to={'/protocoale/' + id}>
            <div className="dc-dossier-row">
              <strong>{copy.sessionTitle(data.sessionNo)}</strong>
              <time dateTime={data.date}>{displayDate(data.date)}</time>
              <span className="dc-dossier-tag">{copy.status[data.status]}</span>
              {data.supervision && (
                <span className="dc-supervision-badge">{t.supervision.sessionBadge}</span>
              )}
              <span className="dc-payment-badge" data-payment-status={data.paymentStatus}>
                {formatPaymentBadge(data)}
              </span>
            </div>
            <div className="dc-dossier-row">
              {data.protocolProvisional ? (
                <span className="dc-dossier-tag">{t.library.provisional}</span>
              ) : (
                <span className="dc-dossier-number">
                  {copy.protocolLabel(formatProtocolNumber(data.protocolNo))}
                </span>
              )}
              {data.editedAfterFinalizeAt !== null && <small>{copy.editedAfterFinalize}</small>}
              {conflicts.length > 0 && <small>{t.conflicts.bannerTitle}</small>}
            </div>
            {preview && <p className="muted">{preview}</p>}
          </Link>
        );
      })}
    </div>
  );
}
