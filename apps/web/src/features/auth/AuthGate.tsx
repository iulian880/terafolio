import { useEffect, useLayoutEffect, useRef } from 'react';
import { startCalendarSync } from '../calendar/bridge/service';
import { startInbox } from '../portal/inbox';
import { Navigate, Outlet, useLocation, useNavigationType } from 'react-router';
import { AUTO_LOCK_MINUTES, PROFILE_DEFAULTS, PROFILE_ID, publicPage } from '@terafolio/shared';
import {
  useSession,
  boot,
  lock,
  refreshMeIfOnline,
  accountDeleted,
  resumeRememberedDevice,
  checkReturningSession,
} from './auth-state';
import { localDb } from '../../local/db';
import { hadAccountHere } from '../../local/had-account';
import { vault } from '../../local/vault';
import { useEntities } from '../../local/entities';
import { onRemoteLock } from '../../lock/broadcast';
import { IDLE_EVENT, startIdleLock } from '../../lock/idle';
import { Spinner, toast } from '../../ui';
import { HOME_PATH } from '../../shell/nav';
import { t } from '../../text/ro';
import { isLegalPath, TERMS_UPDATE_ROUTE } from '../legal/legal-meta';
import { usePageMetadata } from '../landing/usePageMetadata';
import { useNavigationCounts } from '../landing/site-events';
import { usePresence } from '../analytics/usePresence';

const publicPaths = [
  '/bun-venit',
  '/autentificare',
  '/inregistrare',
  '/recuperare',
  '/2fa-pierdut',
];
const workspacePrefixes = [
  HOME_PATH,
  '/biblioteca',
  '/dosare',
  '/protocoale',
  '/calendar',
  '/rapoarte',
  '/financiar',
  '/setari',
];
/** An account that does not accept new legal documents can still take its data and leave. */
const termsUpdateExits = ['/setari/backup', '/setari/cont'];

function isWorkspacePath(pathname: string): boolean {
  return workspacePrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}
export function AuthGate() {
  const { route, epoch, signingOut, resumeDevice } = useSession();
  const { pathname, search, key, state } = useLocation();
  const navigation = useNavigationType();
  const path = pathname.replace(/\/+$/, '') || '/';
  const switching =
    path === '/autentificare' && navigation === 'PUSH' && state?.switchAccount === true;
  const returning =
    !switching && (path === '/autentificare' || path === '/login' || path === '/bun-venit');
  const resume =
    resumeDevice &&
    route === '/deblocare' &&
    !signingOut &&
    (returning || path === '/' || path === '/deblocare' || isWorkspacePath(path));
  // Another screen starts at its top; Back keeps the browser's own position.
  const screen = path.split('/')[1];
  const shown = useRef(screen);
  useLayoutEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    if (navigation === 'PUSH') window.scrollTo(0, 0);
  }, [screen, navigation]);
  useEffect(() => {
    if (!resume) return;
    const visible = () => {
      if (!document.hidden) void resumeRememberedDevice();
    };
    document.addEventListener('visibilitychange', visible);
    visible();
    return () => document.removeEventListener('visibilitychange', visible);
  }, [resume]);
  useEffect(() => {
    if (!returning || (route !== '/autentificare' && route !== '/bun-venit')) return;
    const check = () => {
      if (!document.hidden) void checkReturningSession();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) check();
    };
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', check);
    };
  }, [returning, route]);
  usePageMetadata(pathname);
  const cachedAutoLockMin = useRef<number | null>(null);
  useEffect(() => {
    let live = true;
    void localDb.meta
      .get('autoLockMin')
      .then((row) => {
        if (!live) return;
        const val = typeof row?.value === 'number' ? row.value : null;
        cachedAutoLockMin.current =
          val !== null && (AUTO_LOCK_MINUTES as readonly number[]).includes(val) ? val : null;
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [route, epoch]);
  // Also during a start: its first request may already answer that the account was deleted elsewhere.
  useEffect(() => {
    const deleted = () => {
      // The server repeats it at every start until somebody signs in again; it is news only once.
      const news = hadAccountHere();
      void accountDeleted().then((first) => {
        if (first && news) toast(t.account.deletedToast, { tone: 'info' });
      });
    };
    window.addEventListener('tf-account-deleted', deleted);
    return () => window.removeEventListener('tf-account-deleted', deleted);
  }, []);
  useEffect(() => {
    const off = onRemoteLock(() => {
      void lock(true).then(() => boot(false));
    });
    if (!route) {
      void boot();
      return off;
    }
    const expired = () => {
      // A request still in flight when the vault locked ends as a synthetic 401; with the vault
      // already locked there is nothing left to close, and booting again would empty the
      // sign-in form the person may already be typing into.
      if (!vault.isUnlocked()) return;
      void lock().then(() => boot(false));
    };
    const online = () => {
      if (!vault.isUnlocked()) void boot();
      else void refreshMeIfOnline();
    };
    window.addEventListener('tf-unauthorized', expired);
    window.addEventListener('online', online);
    const idle = startIdleLock({
      minutes: () => {
        const profile = useEntities.getState().records.get(PROFILE_ID);
        if (profile?.kind === 'profile') return profile.data.autoLockMin;
        return cachedAutoLockMin.current ?? PROFILE_DEFAULTS.autoLockMin;
      },
      onIdle: () => {
        window.dispatchEvent(new Event(IDLE_EVENT));
        if (vault.isUnlocked()) void lock();
        else if (
          pathname === '/recuperare' ||
          pathname.startsWith('/inregistrare') ||
          pathname === '/2fa-pierdut'
        )
          window.location.reload();
      },
    });
    return () => {
      off();
      idle();
      window.removeEventListener('tf-unauthorized', expired);
      window.removeEventListener('online', online);
    };
  }, [route, epoch, pathname]);
  if (!route || signingOut || resume)
    return (
      <main className="tf-auth-page">
        <Spinner label={t.app.loading} />
      </main>
    );
  const isWorkspaceRoute = route === HOME_PATH || route === '/setari/profil';
  const needsVault =
    isWorkspaceRoute ||
    route === '/inregistrare/kit-recuperare' ||
    route === '/inregistrare/pin' ||
    route === TERMS_UPDATE_ROUTE;
  const targetRoute = needsVault && !vault.isUnlocked() ? '/deblocare?mod=parola' : route;
  const ready =
    (targetRoute === HOME_PATH || targetRoute === '/setari/profil') && vault.isUnlocked();
  // A device that never had an account sees the landing first, even when an old tab or a
  // remembered address opens the sign-in page directly ("default" = first load, no in-app history).
  // Arriving from the landing's "Am deja cont" link carries its own key, also across a reload.
  const freshLoginLoad =
    targetRoute === '/bun-venit' && pathname === '/autentificare' && key === 'default';
  // An old history entry, bookmark or welcome link is never a request to
  // switch accounts. Only the explicit action on the unlock screen is.
  const returnToUnlock = returning && targetRoute.startsWith('/deblocare');
  // The legal documents stay readable in every state, signed in or not.
  const allowed =
    (pathname.startsWith('/ghid/') && !!publicPage(pathname)) ||
    isLegalPath(pathname) ||
    (targetRoute === TERMS_UPDATE_ROUTE && termsUpdateExits.includes(pathname)) ||
    (freshLoginLoad || returnToUnlock
      ? false
      : ready
        ? isWorkspacePath(pathname)
        : pathname + search === targetRoute ||
          ((targetRoute === '/autentificare' ||
            targetRoute === '/bun-venit' ||
            targetRoute.startsWith('/deblocare')) &&
            publicPaths.includes(pathname)));
  if (!allowed) return <Navigate to={targetRoute} replace />;
  return <VisiblePage key={epoch} path={pathname} signedIn={ready} />;
}

function VisiblePage({ path, signedIn }: { path: string; signedIn: boolean }) {
  useEffect(() => (signedIn ? startCalendarSync() : undefined), [signedIn]);
  useEffect(() => (signedIn ? startInbox() : undefined), [signedIn]);
  useNavigationCounts(path);
  usePresence(path, signedIn);
  return <Outlet />;
}
