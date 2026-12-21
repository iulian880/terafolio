import { useState, useEffect } from 'react';
import { livePages, type OnlineReport } from '@dc/shared';
import { Icon } from '../../ui';
import { getOnlineReport } from '../settings/account-api';

type Snapshot = { report: OnlineReport; at: Date };
const time = new Intl.DateTimeFormat('ro-RO', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function useLiveReport() {
  const [snapshot, setSnapshot] = useState<Snapshot | null | 'error'>(null);
  useEffect(() => {
    let generation = 0;
    let timer: number | undefined;
    let deadline: number | undefined;
    function stop() {
      generation++;
      clearTimeout(timer);
      clearTimeout(deadline);
    }
    function refresh() {
      stop();
      if (document.hidden || !navigator.onLine) {
        setSnapshot(navigator.onLine ? null : 'error');
        return;
      }
      const run = generation;
      deadline = window.setTimeout(() => setSnapshot('error'), 8000);
      getOnlineReport()
        .then((report) => {
          if (run === generation) setSnapshot({ report, at: new Date() });
        })
        .catch(() => {
          if (run === generation) setSnapshot('error');
        })
        .finally(() => {
          if (run === generation) {
            clearTimeout(deadline);
            timer = window.setTimeout(refresh, 4000);
          }
        });
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, []);
  return snapshot;
}

function Duration({ seconds }: { seconds: number }) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return (
    <time
      dateTime={'PT' + seconds + 'S'}
      aria-label={(h ? h + ' h ' : '') + m + ' min ' + s + ' s'}
    >
      {h ? pad(h) + ':' : ''}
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
          <Icon name="chevronRight" className="dc-icon-sm" />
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

export function LivePanel() {
  const snapshot = useLiveReport();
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
    <details className="stats-live" open>
      <summary>
        <div>
          <h2>
            <span className={rows ? 'live-dot' : 'live-dot paused'} />
            Acum online
          </h2>
          <span aria-live="polite">
            {!rows ? (
              snapshot === 'error' ? (
                'Conexiune întreruptă. Reîncercăm…'
              ) : (
                'Se actualizează…'
              )
            ) : (
              <>
                <strong>{signed}</strong> {signed === 1 ? 'cont' : 'conturi'} ·{' '}
                <strong>{publicTabs}</strong> {publicTabs === 1 ? 'filă publică' : 'file publice'}
              </>
            )}
          </span>
        </div>
        <Icon name="chevronRight" />
      </summary>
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
    </details>
  );
}
