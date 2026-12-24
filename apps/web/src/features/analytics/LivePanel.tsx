import { useState, useEffect, type ReactNode } from 'react';
import { livePages, type OnlineReport } from '@terafolio/shared';
import { Icon } from '../../ui';
import { AccountCount, AccountRows } from '../settings/ConnectedAccounts';
import { getOnlineAccounts, getOnlineReport } from '../settings/account-api';
import { useLiveSnapshot } from '../settings/useLiveSnapshot';

const time = new Intl.DateTimeFormat('ro-RO', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function Duration({ seconds, showHours = false }: { seconds: number; showHours?: boolean }) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    <time
      dateTime={'PT' + seconds + 'S'}
      aria-label={(h ? h + ' h ' : '') + m + ' min ' + s + ' s'}
    >
      {h || showHours ? pad(h) + ':' : ''}
      {pad(m)}:{pad(s)}
    </time>
  );
}

function OnlineUser({ row, tick }: { row: OnlineReport['online'][number]; tick: number }) {
  return (
    <li>
      <details className="live-user">
        <summary>
          <div className="live-person">
            <strong>
              {row.kind === 'self'
                ? 'Tu'
                : (row.kind === 'guest' ? 'Vizitator ' : 'Utilizator ') + row.number}
            </strong>
          </div>
          <div className="live-current">
            {row.durations.map(({ page, currentSeconds }) =>
              currentSeconds === null ? null : (
                <span className="live-screen" key={page}>
                  <span>{livePages[page]}</span>
                  <Duration seconds={currentSeconds + tick} />
                </span>
              ),
            )}
          </div>
          <Icon name="chevronRight" className="tf-icon-sm" />
        </summary>
        <div className="live-totals">
          <strong>Timp total pe pagină în această vizită</strong>
          <dl>
            {row.durations.map(({ page, totalSeconds, currentSeconds }) => (
              <div className="live-screen" key={page}>
                <dt>{livePages[page]}</dt>
                <dd>
                  <Duration seconds={totalSeconds + (currentSeconds === null ? 0 : tick)} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </details>
    </li>
  );
}

export function LiveCard({
  className,
  title,
  icon,
  summary,
  failed,
  children,
}: {
  className: string;
  title: string;
  icon?: ReactNode;
  summary: ReactNode;
  failed: boolean;
  children: ReactNode;
}) {
  return (
    <details className={'stats-live-card ' + className} open>
      <summary>
        <div>
          <h2>
            {icon ?? <span className={summary ? 'live-dot' : 'live-dot paused'} />}
            {title}
          </h2>
          <span aria-live="polite">
            {summary ?? (failed ? 'Conexiune întreruptă. Reîncercăm…' : 'Se actualizează…')}
          </span>
        </div>
        <Icon name="chevronRight" />
      </summary>
      {children}
    </details>
  );
}

export function OnlineAccountsPanel({ viewer }: { viewer: string }) {
  const snapshot = useLiveSnapshot(getOnlineAccounts);
  const accounts = snapshot && snapshot !== 'error' ? snapshot.report.accounts : null;
  return (
    <LiveCard
      className="stats-accounts connected-list"
      title="Conturi online"
      failed={snapshot === 'error'}
      summary={accounts && <AccountCount accounts={accounts} />}
    >
      {accounts && (
        <>
          <AccountRows accounts={accounts} viewer={viewer} />
          {accounts.length > 0 && <p>Include și conturile care se sincronizează în fundal.</p>}
        </>
      )}
    </LiveCard>
  );
}

export function LivePanel() {
  const snapshot = useLiveSnapshot(getOnlineReport);
  const rows = snapshot && snapshot !== 'error' ? snapshot.report.online : null;
  const publicTabs = rows?.filter((r) => r.kind === 'guest').length ?? 0;
  const signed = (rows?.length ?? 0) - publicTabs;
  // A single clock for the list. Reconcile with server timings on every snapshot.
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!rows?.length) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [rows]);
  const tick =
    snapshot && snapshot !== 'error'
      ? Math.max(0, Math.floor((now - snapshot.at.getTime()) / 1000))
      : 0;
  return (
    <LiveCard
      className="stats-live"
      title="Acum online"
      failed={snapshot === 'error'}
      summary={
        rows && (
          <>
            <strong>{signed}</strong> {signed === 1 ? 'cont' : 'conturi'} ·{' '}
            <strong>{publicTabs}</strong> {publicTabs === 1 ? 'filă publică' : 'file publice'}
          </>
        )
      }
    >
      {rows && snapshot && snapshot !== 'error' && (
        <>
          {rows.length ? (
            <ul aria-label="Pagini vizibile acum">
              {rows.map((row) => (
                <OnlineUser key={row.number} row={row} tick={tick} />
              ))}
            </ul>
          ) : (
            <p>Nu sunt pagini vizibile raportate acum.</p>
          )}
          <p>
            Deschide un rând pentru totalurile vizitei. Lista se actualizează la 4 secunde. Ultima
            actualizare la {time.format(snapshot.at)}.
          </p>
        </>
      )}
    </LiveCard>
  );
}
