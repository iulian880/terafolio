import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useSession, boot, lock } from './auth-state';
import { vault } from '../../local/vault';
import { selectProfile, useEntities } from '../../local/entities';
import { onRemoteLock } from '../../lock/broadcast';
import { startIdleLock } from '../../lock/idle';
import { Spinner } from '../../ui';
import { t } from '../../text/ro';

const publicPaths = ['/autentificare', '/inregistrare', '/recuperare', '/2fa-pierdut'];
export function AuthGate() {
  const { route, epoch } = useSession();
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (!route) {
      void boot();
      return;
    }
    const off = onRemoteLock(() => {
      void lock(true).then(boot);
    });
    const expired = () => {
      void lock().then(boot);
    };
    const online = () => {
      if (!vault.isUnlocked()) void boot();
    };
    window.addEventListener('dc-unauthorized', expired);
    window.addEventListener('online', online);
    const idle = startIdleLock({
      minutes: () => selectProfile(useEntities.getState()).autoLockMin,
      onIdle: () => {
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
      window.removeEventListener('dc-unauthorized', expired);
      window.removeEventListener('online', online);
    };
  }, [route, epoch, pathname]);
  if (!route)
    return (
      <main className="dc-auth-page">
        <Spinner label={t.app.loading} />
      </main>
    );
  const ready = route === '/setari/profil' && vault.isUnlocked();
  const allowed = ready
    ? pathname.startsWith('/setari')
    : pathname + search === route ||
      ((route === '/autentificare' || route.startsWith('/deblocare')) &&
        publicPaths.includes(pathname));
  if (!allowed) return <Navigate to={route} replace />;
  return <Outlet key={epoch} />;
}
