import { useState, useEffect } from 'react';
type Snapshot<T> = { report: T; at: Date };

export function useLiveSnapshot<T>(
  read: () => Promise<T>,
  { intervalMs = 4000, delayMs = 0 }: { intervalMs?: number; delayMs?: number } = {},
) {
  const [state, setState] = useState<{ source: typeof read; value: Snapshot<T> | 'error' } | null>(
    null,
  );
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
        setState(navigator.onLine ? null : { source: read, value: 'error' });
        return;
      }
      const run = generation;
      const failed = () => {
        if (run === generation) setState({ source: read, value: 'error' });
      };
      deadline = window.setTimeout(failed, 8000);
      read()
        .then((report) => {
          if (run === generation) setState({ source: read, value: { report, at: new Date() } });
        })
        .catch(failed)
        .finally(() => {
          if (run === generation) {
            clearTimeout(deadline);
            timer = window.setTimeout(refresh, intervalMs);
          }
        });
    }
    if (delayMs) timer = window.setTimeout(refresh, delayMs);
    else refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
    };
  }, [read, intervalMs, delayMs]);
  // Never show a previous filter's result under a different search or sort.
  return state?.source === read ? state.value : null;
}
