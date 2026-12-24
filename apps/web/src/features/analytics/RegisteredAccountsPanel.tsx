import { useCallback, useState } from 'react';
import {
  REGISTERED_PAGE_SIZE,
  type RegisteredAccounts,
  type RegisteredQuery,
} from '@terafolio/shared';
import { fmtDateTime } from '../../text/ro';
import { Button, Icon } from '../../ui';
import { getRegisteredAccounts } from '../settings/account-api';
import { useLiveSnapshot } from '../settings/useLiveSnapshot';
import { Duration, LiveCard } from './LivePanel';

function AccountRow({
  email,
  createdAt,
  lastSeenAt,
  emailVerified,
  loginCount,
  visibleSeconds,
}: RegisteredAccounts['accounts'][number]) {
  return (
    <li>
      <div className="registered-identity">
        <bdi dir="ltr">{email}</bdi>
        <span className={emailVerified ? 'email-confirmed' : 'email-pending'}>
          <Icon name={emailVerified ? 'checkCircle' : 'clock'} className="tf-icon-sm" />
          {emailVerified ? 'Confirmat' : 'Neconfirmat'}
        </span>
      </div>
      <div>
        <span>Data creării</span>
        <time dateTime={createdAt}>{fmtDateTime(createdAt)}</time>
      </div>
      <div>
        <span>Ultima activitate</span>
        {lastSeenAt ? (
          <time dateTime={lastSeenAt}>{fmtDateTime(lastSeenAt)}</time>
        ) : (
          <em>Fără date</em>
        )}
      </div>
      <div>
        <span>Autentificări</span>
        <strong>{loginCount.toLocaleString('ro-RO')}</strong>
      </div>
      <div>
        <span>Timp total</span>
        <Duration seconds={visibleSeconds} showHours />
      </div>
    </li>
  );
}

export function RegisteredAccountsPanel() {
  const [input, setInput] = useState<RegisteredQuery>({ query: '', sort: 'created', page: 1 });
  const read = useCallback(() => getRegisteredAccounts(input), [input]);
  const snapshot = useLiveSnapshot(read, { intervalMs: 60_000, delayMs: input.query ? 250 : 0 });
  const data = snapshot && snapshot !== 'error' ? snapshot.report : null;
  const pages = data ? Math.ceil(data.total / REGISTERED_PAGE_SIZE) : 0;
  const filtered = input.query.trim() !== '';
  return (
    <LiveCard
      title="Conturi înregistrate"
      className="stats-registered"
      icon={<Icon name="user" />}
      failed={snapshot === 'error'}
      summary={
        data && (
          <>
            <strong>{data.total}</strong>{' '}
            {filtered
              ? data.total === 1
                ? 'rezultat'
                : 'rezultate'
              : data.total === 1
                ? 'cont'
                : 'conturi'}
          </>
        )
      }
    >
      <div className="registered-tools">
        <label className="connected-search">
          <Icon name="search" className="tf-icon-sm" />
          <input
            type="search"
            className="tf-input"
            aria-label="Caută în conturile înregistrate"
            placeholder="Caută după email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={254}
            value={input.query}
            onChange={(e) => setInput({ ...input, query: e.target.value, page: 1 })}
          />
        </label>
        <select
          aria-label="Sortează conturile înregistrate"
          className="tf-input"
          value={input.sort}
          onChange={(e) =>
            setInput({ ...input, sort: e.target.value as RegisteredQuery['sort'], page: 1 })
          }
        >
          <option value="created">Cele mai noi</option>
          <option value="active">Ultima activitate</option>
          <option value="logins">Cele mai multe autentificări</option>
          <option value="duration">Cel mai mult timp</option>
          <option value="email">Email A–Z</option>
        </select>
      </div>
      {data &&
        (data.total ? (
          <>
            <div className="registered-heading" aria-hidden="true">
              <span>Email</span>
              <span>Data creării</span>
              <span>Ultima activitate</span>
              <span>Autentificări</span>
              <span>Timp total</span>
            </div>
            <ul aria-label="Conturi înregistrate">
              {data.accounts.map((account) => (
                <AccountRow key={account.email} {...account} />
              ))}
            </ul>
            <footer>
              <p>
                Timp cu aplicația vizibilă
                {data.timingSince && ' din ' + data.timingSince.split('-').reverse().join('.')}.
                Ultima activitate include sincronizarea în fundal. Ora României.
              </p>
              {pages > 1 && (
                <nav aria-label="Paginile conturilor">
                  <Button
                    aria-label="Pagina anterioară"
                    isDisabled={data.page <= 1}
                    onPress={() => setInput({ ...input, page: data.page - 1 })}
                  >
                    <Icon name="chevronLeft" />
                  </Button>
                  <span aria-live="polite">
                    {(data.page - 1) * REGISTERED_PAGE_SIZE + 1}–
                    {Math.min(data.page * REGISTERED_PAGE_SIZE, data.total)} din {data.total}
                  </span>
                  <Button
                    aria-label="Pagina următoare"
                    isDisabled={data.page >= pages}
                    onPress={() => setInput({ ...input, page: data.page + 1 })}
                  >
                    <Icon name="chevronRight" />
                  </Button>
                </nav>
              )}
            </footer>
          </>
        ) : (
          <p>
            {filtered ? 'Niciun cont nu corespunde căutării.' : 'Nu există conturi înregistrate.'}
          </p>
        ))}
    </LiveCard>
  );
}
