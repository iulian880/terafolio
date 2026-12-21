import { Link, Navigate } from 'react-router';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { Icon, Spinner } from '../../ui';
import { useSession } from '../auth/auth-state';
import { getOnlineAccounts } from './account-api';
import { useLiveSnapshot } from './useLiveSnapshot';
import { AccountCount, AccountRows } from './ConnectedAccounts';
import { AdminGate } from '../analytics/AdminGate';

const time = new Intl.DateTimeFormat('ro-RO', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function OnlineAccountsScreen() {
  const me = useSession((s) => s.me);
  if (!me?.canViewAnalytics) return <Navigate to="/setari/profil" replace />;
  return (
    <WorkspaceShell>
      <AdminGate key={me.userId} required={!!me.analyticsStepUp}>
        <Directory viewer={me.email} />
      </AdminGate>
    </WorkspaceShell>
  );
}

function Directory({ viewer }: { viewer: string }) {
  const snapshot = useLiveSnapshot(getOnlineAccounts);
  return (
    <section className="connected-accounts">
      <nav aria-label="Administrare">
        <Link to="/setari/profil">
          <Icon name="chevronLeft" />
          Profil
        </Link>
        <Link to="/setari/statistici">
          Statistici Terafolio
          <Icon name="chevronRight" />
        </Link>
      </nav>
      <h1>Conturi online</h1>
      {snapshot === 'error' ? (
        <p role="status">Conexiune întreruptă. Reîncercăm automat…</p>
      ) : !snapshot ? (
        <Spinner label="Se încarcă lista de conturi" />
      ) : (
        <>
          <div className="connected-list">
            <div className="connected-count" role="status">
              <AccountCount accounts={snapshot.report.accounts} />
            </div>
            <AccountRows viewer={viewer} accounts={snapshot.report.accounts} />
          </div>
          <p>Actualizat la {time.format(snapshot.at)} · La fiecare 4 secunde</p>
          <p>
            Un cont apare o singură dată, inclusiv când este conectat de pe mai multe dispozitive.
            Sincronizarea poate rămâne activă și în fundal.
          </p>
        </>
      )}
    </section>
  );
}
