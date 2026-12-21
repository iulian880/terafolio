import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import type { OnlineAccounts } from '@dc/shared';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { Icon, Spinner } from '../../ui';
import { useSession } from '../auth/auth-state';
import { getOnlineAccounts } from './account-api';
import { useLiveSnapshot } from './useLiveSnapshot';
import './online-accounts.css';

const time = new Intl.DateTimeFormat('ro-RO', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function OnlineAccountsScreen() {
  const me = useSession((s) => s.me);
  if (!me?.canViewAnalytics) return <Navigate to="/setari/profil" replace />;
  return (
    <WorkspaceShell>
      <Directory viewer={me.email} />
    </WorkspaceShell>
  );
}

function Directory({ viewer }: { viewer: string }) {
  const snapshot = useLiveSnapshot(getOnlineAccounts);
  return (
    <section className="connected-accounts">
      <nav aria-label="Administrare">
        <Link to="/setari/profil">
          <Icon name="chevronLeft" />
          Profil
        </Link>
        <Link to="/setari/statistici">
          Statistici Terafolio
          <Icon name="chevronRight" />
        </Link>
      </nav>
      <h1>Conturi online</h1>
      {snapshot === 'error' ? (
        <p role="status">Conexiune întreruptă. Reîncercăm automat…</p>
      ) : !snapshot ? (
        <Spinner label="Se încarcă lista de conturi" />
      ) : (
        <>
          <AccountList viewer={viewer} accounts={snapshot.report.accounts} />
          <p>Actualizat la {time.format(snapshot.at)} · La fiecare 4 secunde</p>
          <p>
            Un cont apare o singură dată, inclusiv când este conectat de pe mai multe dispozitive.
            Sincronizarea poate rămâne activă și în fundal.
          </p>
        </>
      )}
    </section>
  );
}

function AccountList({ accounts, viewer }: OnlineAccounts & { viewer: string }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const matches = term ? accounts.filter((row) => row.email.includes(term)) : accounts;
  const sessions = accounts.reduce((total, row) => total + row.sessions, 0);
  return (
    <div className="connected-list">
      <div className="connected-count" role="status">
        <strong>
          {accounts.length} {accounts.length === 1 ? 'cont' : 'conturi'}
        </strong>
        <span>
          {sessions} {sessions === 1 ? 'sesiune activă' : 'sesiuni active'}
        </span>
      </div>
      {(accounts.length > 7 || query) && (
        <label className="connected-search">
          <Icon name="search" className="dc-icon-sm" />
          <input
            type="search"
            className="dc-input"
            aria-label="Caută după email"
            placeholder="Caută după email"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {matches.length === 0 ? (
        <p>{term ? 'Niciun email nu corespunde căutării.' : 'Nu sunt conturi conectate acum.'}</p>
      ) : (
        <ul aria-label="Conturi conectate la sincronizare">
          {matches.map(({ email, sessions: active }) => (
            <li key={email}>
              <div className="connected-email">
                <bdi dir="ltr">{email}</bdi>
                {email === viewer && <span>Tu</span>}
              </div>
              <span className="connected-sessions">
                {active} {active === 1 ? 'sesiune' : 'sesiuni'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
