import { useState, useEffect } from 'react';
type Snapshot<T> = { report: T; at: Date };

export function useLiveSnapshot<T>(read: () => Promise<T>) {
  const [snapshot, setSnapshot] = useState<Snapshot<T> | null | 'error'>(null);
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
      read()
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
  }, [read]);
  return snapshot;
}
