import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatProtocolNumber, sessionPreview, type SessionData } from '@terafolio/shared';
import type { SessionRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import { searchFor } from '../command/CommandPalette';
import { CollectPayment, unpaidSessions } from '../financial/CollectPayment';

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
  number,
}: {
  sessions: readonly SessionRecord[];
  newSession: ReactNode;
  number: string;
}) {
  if (!sessions.length)
    return (
      <div className="tf-dossier-empty">
        <p>Nicio ședință înregistrată încă</p>
        {newSession}
      </div>
    );
  const ordered = [...sessions].sort(
    (a, b) =>
      b.data.sessionNo - a.data.sessionNo || b.createdAt - a.createdAt || b.id.localeCompare(a.id),
  );
  const list = (
    <ul className="tf-session-cards">
      {ordered.map((session) => {
        const { data, id, conflicts } = session;
        const preview = sessionPreview(data);
        const owed = unpaidSessions([session]).length > 0;
        return (
          <li key={id}>
            <Link className="tf-session-card" to={'/protocoale/' + id}>
              <span className="session-head">
                <strong>{copy.sessionTitle(data.sessionNo)}</strong>
                <time dateTime={data.date}>{displayDate(data.date)}</time>
                {data.status === 'in_lucru' && (
                  <span className="tf-dossier-tag">{copy.status.in_lucru}</span>
                )}
                {data.protocolProvisional && (
                  <span className="tf-dossier-tag">{t.library.provisional}</span>
                )}
                {data.supervision && (
                  <span className="tf-supervision-badge">{t.supervision.sessionBadge}</span>
                )}
              </span>
              {preview && <span className="session-preview">{preview}</span>}
              <span className="session-foot">
                {!data.protocolProvisional && (
                  <span>{copy.protocolLabel(formatProtocolNumber(data.protocolNo))}</span>
                )}
                {!owed && (data.status === 'finalizata' || data.paymentStatus !== 'neplatita') && (
                  <span className="tf-payment-badge" data-payment-status={data.paymentStatus}>
                    {formatPaymentBadge(data)}
                  </span>
                )}
                {data.editedAfterFinalizeAt !== null && <span>{copy.editedAfterFinalize}</span>}
                {conflicts.length > 0 && <span>{t.conflicts.bannerTitle}</span>}
              </span>
            </Link>
            {owed && (
              <div className="session-owed">
                <span className="tf-payment-badge" data-payment-status="neplatita">
                  {formatPaymentBadge(data)}
                </span>
                <CollectPayment session={session} label={copy.sessionTitle(data.sessionNo)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
  if (sessions.length < 4) return list;
  return (
    <>
      <button type="button" className="session-search" onClick={() => searchFor(number + ' ')}>
        <Icon name="search" className="tf-icon-sm" /> Caută în ședințe
      </button>
      {list}
    </>
  );
}
