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

export function LivePanel() {
  const snapshot = useLiveReport();
  const rows = snapshot && snapshot !== 'error' ? snapshot.report.online : null;
  const publicTabs = rows?.filter((r) => r.kind === 'guest').length ?? 0;
  const signed = (rows?.length ?? 0) - publicTabs;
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
                <li key={row.number}>
                  <strong>
                    {row.kind === 'self'
                      ? 'Tu'
                      : (row.kind === 'guest' ? 'Vizitator ' : 'Utilizator ') + row.number}
                  </strong>
                  <span>{row.pages.map((key) => livePages[key]).join(' · ')}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nu sunt pagini vizibile raportate acum.</p>
          )}
          <p>
            Actualizat la {time.format(snapshot.at)} · La fiecare 4 secunde. Un cont apare o singură
            dată. Vizitatorii fără cont sunt numărați pe file.
          </p>
        </>
      )}
    </details>
  );
}
