import { useEffect, useRef } from 'react';
import { PUBLIC_PAGES, type LivePage, type PresenceSignal } from '@terafolio/shared';
import { metricsEnabled, screenCode } from '../landing/site-events';

const specific = new Map<string, LivePage>([
  [PUBLIC_PAGES.protocol, 'protocolGuide'],
  [PUBLIC_PAGES.calendar, 'calendarGuide'],
  [PUBLIC_PAGES.offline, 'offlineGuide'],
  [PUBLIC_PAGES.privacy, 'privacy'],
  [PUBLIC_PAGES.terms, 'terms'],
  [PUBLIC_PAGES.agreement, 'agreement'],
  ['/setari/profil', 'profile'],
  ['/setari/securitate', 'security'],
  ['/setari/cont', 'account'],
  ['/setari/server', 'server'],
  ['/setari/statistici', 'analytics'],
]);

type Channel = { tab: string; seq: number; visible: boolean };
function publish(channel: Channel, page: LivePage | null, signedIn: boolean) {
  if (!metricsEnabled() || (!page && !channel.visible)) return;
  channel.visible = !!page;
  const signal: PresenceSignal = { tab: channel.tab, seq: ++channel.seq, page };
  void fetch('/api/presence', {
    method: 'POST',
    // WebKit sends Origin: null for same-origin mode with no-referrer.
    // Keep the relative endpoint, strict API origin check and redirect ban.
    mode: 'cors',
    cache: 'no-store',
    credentials: signedIn && page ? 'same-origin' : 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    keepalive: true,
    body: JSON.stringify(signal),
  }).catch(() => {});
}

// No page parameters or persistent identifier. The channel ends on account changes.
export function usePresence(path: string, signedIn: boolean) {
  const current = useRef<Channel | null>(null);
  const page = specific.get(path) ?? screenCode(path);
  useEffect(() => {
    return () => {
      if (current.current) publish(current.current, null, false);
      current.current = null;
    };
  }, []);
  useEffect(() => {
    const hide = () => {
      if (current.current) publish(current.current, null, false);
    };
    if (!page || page === 'h') {
      hide();
      return;
    }
    let suspended = false;
    const ping = () => {
      if (suspended || document.visibilityState !== 'visible') {
        hide();
        return;
      }
      if (!metricsEnabled()) return;
      current.current ??= { tab: crypto.randomUUID(), seq: 0, visible: false };
      publish(current.current, page, signedIn);
    };
    const suspend = () => {
      suspended = true;
      hide();
    };
    const resume = () => {
      suspended = false;
      ping();
    };
    ping();
    const timer = window.setInterval(ping, 15_000);
    document.addEventListener('visibilitychange', ping);
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', resume);
    window.addEventListener('online', ping);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('online', ping);
    };
  }, [page, signedIn]);
}
