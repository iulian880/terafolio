import { useEffect, useRef } from 'react';
import {
  RELEASE,
  publicPage,
  validFlow,
  type BrowserCounter,
  type ScreenCode,
  type SiteAction,
} from '@terafolio/shared';

// Explicit public actions only. No global click handlers, session cookies, URL, storage or retry queue.
export function siteAction(action: SiteAction) {
  if (publicPage(location.pathname)) sendCount(action);
}
export function browserCount(counter: BrowserCounter) {
  sendCount('app_' + RELEASE + '_' + counter);
}

export function metricsEnabled() {
  return (
    import.meta.env.PROD &&
    navigator.onLine &&
    navigator.doNotTrack !== '1' &&
    !('globalPrivacyControl' in navigator && navigator.globalPrivacyControl)
  );
}
function sendCount(action: string) {
  if (!metricsEnabled()) return;
  void fetch('/api/site-event', {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    // WebKit sends Origin: null for same-origin mode with no-referrer.
    // Keep the relative endpoint, strict API origin check and redirect ban.
    mode: 'cors',
    redirect: 'error',
    keepalive: true,
    body: action,
  }).catch(() => {});
}

const routes = new Map<string, ScreenCode>([
  ['/bun-venit', 'a'],
  ['/autentificare', 'd'],
  ['/inregistrare', 'e'],
  ['/inregistrare/verificare', 'f'],
  ['/deblocare', 'h'],
  // Both are the workspace's front door; the stored vocabulary has no letter of its own for today.
  ['/astazi', 'i'],
  ['/biblioteca', 'i'],
  ['/calendar', 'l'],
  ['/rapoarte', 'm'],
  ['/rapoarte/financiar', 'n'],
  ['/setari/backup', 'p'],
  ['/recuperare', 'q'],
  ['/2fa-pierdut', 'q'],
]);

export function screenCode(path: string): ScreenCode | undefined {
  if (routes.has(path)) return routes.get(path);
  if (path.startsWith('/ghid/')) return 'b';
  if (publicPage(path) && path !== '/') return 'c';
  if (path.startsWith('/inregistrare/')) return 'g';
  if (path.startsWith('/biblioteca/')) return 'j';
  if (path.startsWith('/protocoale/')) return 'k';
  if (path.startsWith('/setari/') && path !== '/setari/statistici') return 'o';
  return undefined;
}

// Keep at most six coarse steps in RAM, with no route parameters, clocks or join key.
// Flush on leaving a tab or locking. Never carry a path from one account to another.
export function useNavigationCounts(path: string) {
  const steps = useRef('');
  const code = screenCode(path);
  useEffect(() => {
    function finish() {
      const key = 'flow_' + steps.current;
      steps.current = '';
      if (validFlow(key)) sendCount(key);
    }
    function onVisibility() {
      if (document.hidden) finish();
    }
    window.addEventListener('pagehide', finish);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', finish);
      document.removeEventListener('visibilitychange', onVisibility);
      finish();
    };
  }, []);
  useEffect(() => {
    if (!metricsEnabled()) {
      steps.current = '';
      return;
    }
    if (!code || steps.current.endsWith(code)) return;
    steps.current += code;
    if (steps.current.length === 6 || code === 'h' || code === 'd') {
      const key = 'flow_' + steps.current;
      steps.current = code;
      if (validFlow(key)) sendCount(key);
    }
  }, [code]);
}

export function useSiteView() {
  const id = typeof location === 'undefined' ? undefined : publicPage(location.pathname);
  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(() => siteAction(`view_${id}`), 0);
    return () => clearTimeout(timer);
  }, [id]);
}
