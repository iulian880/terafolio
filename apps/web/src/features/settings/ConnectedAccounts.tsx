import { useState } from 'react';
import type { OnlineAccounts } from '@terafolio/shared';
import { Icon } from '../../ui';
import './online-accounts.css';

export function AccountCount({ accounts }: OnlineAccounts) {
  const sessions = accounts.reduce((total, row) => total + row.sessions, 0);
  return (
    <>
      <strong>
        {accounts.length} {accounts.length === 1 ? 'cont' : 'conturi'}
      </strong>
      <span>
        {sessions} {sessions === 1 ? 'sesiune activă' : 'sesiuni active'}
      </span>
    </>
  );
}

export function AccountRows({ accounts, viewer }: OnlineAccounts & { viewer: string }) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const matches = term ? accounts.filter((row) => row.email.includes(term)) : accounts;
  return (
    <>
      {(accounts.length > 7 || query) && (
        <label className="connected-search">
          <Icon name="search" className="tf-icon-sm" />
          <input
            type="search"
            className="tf-input"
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
    </>
  );
}
