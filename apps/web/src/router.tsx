import { ProtocolScreen } from './features/protocol/ProtocolScreen';
import {
  NavLink,
  Navigate,
  Outlet,
  createBrowserRouter,
  useLocation,
  useParams,
  type RouteObject,
} from 'react-router';
import { WorkspaceShell } from './shell/WorkspaceShell';
import { CalendarScreen } from './features/calendar/CalendarScreen';
import { FinancialScreen } from './features/financial/FinancialScreen';
import { LibraryScreen } from './features/library/LibraryScreen';
import { DossierScreen } from './features/dossier/DossierScreen';
import { useMediaQuery } from './shell/useMediaQuery';
import { t } from './text/ro';
import { Button, Icon } from './ui';
import { AuthGate } from './features/auth/AuthGate';
import { LoginScreen } from './features/auth/LoginScreen';
import { UnlockScreen } from './features/auth/UnlockScreen';
import { boot } from './features/auth/auth-state';
import { RegisterScreen } from './features/onboarding/RegisterScreen';
import { VerifyEmailScreen } from './features/onboarding/VerifyEmailScreen';
import { Setup2faScreen, ResumeBackup } from './features/onboarding/Setup2faScreen';
import { KitStep } from './features/onboarding/KitStep';
import { SetPinScreen } from './features/onboarding/SetPinScreen';
import { Entry } from './features/forms';
import { ForgotPasswordScreen } from './features/recovery/ForgotPasswordScreen';
import { Lost2faScreen } from './features/recovery/Lost2faScreen';
import { ProfileScreen } from './features/settings/ProfileScreen';
import { SecurityScreen } from './features/settings/SecurityScreen';
import { SaveBadge, SecurityStatus } from './features/settings/SettingsStatus';

function LegacyDossierRedirect() {
  const { clientId } = useParams();
  return <Navigate to={`/biblioteca/${encodeURIComponent(clientId ?? '')}`} replace />;
}

function ReportsDashboardPlaceholder() {
  return (
    <WorkspaceShell>
      <section className="dc-page-card">
        <h1>{t.reports.title}</h1>
        <p className="muted">{t.reports.placeholderDescription}</p>
        <nav aria-label={t.reports.title} className="dc-tabs-nav">
          <NavLink to="/rapoarte" end className="dc-tab-link">
            <Icon name="barChart" className="dc-icon-sm" />
            {t.reports.tabs.dashboard}
          </NavLink>
          <NavLink to="/rapoarte/financiar" className="dc-tab-link">
            <Icon name="wallet" className="dc-icon-sm" />
            {t.reports.tabs.financial}
          </NavLink>
        </nav>
      </section>
    </WorkspaceShell>
  );
}

function SettingsLayout() {
  const desktop = useMediaQuery('(min-width: 1024px)');
  const security = useLocation().pathname.startsWith('/setari/securitate');
  return (
    <WorkspaceShell>
      {desktop ? (
        <section className="settings settings-split">
          <aside className="settings-master">
            <h1>{t.settings.title}</h1>
            <nav aria-label={t.settings.title} className="settings-sections">
              <NavLink to="/setari/profil" className="settings-row">
                <Icon name="user" />
                <span>
                  <strong>{t.settings.profileRow}</strong>
                  <small>{t.settings.profileRowHint}</small>
                </span>
                <Icon name="chevronRight" className="dc-icon-sm" />
              </NavLink>
              <NavLink to="/setari/securitate" className="settings-row">
                <Icon name="shield" />
                <span>
                  <strong>{t.settings.securityRow}</strong>
                  <small>{t.settings.securityRowHint}</small>
                </span>
                <Icon name="chevronRight" className="dc-icon-sm" />
              </NavLink>
            </nav>
            <SecurityStatus />
          </aside>
          <div className="settings-detail">
            <SettingsTopbar />
            <div className="dc-page-card">
              <Outlet />
            </div>
          </div>
        </section>
      ) : (
        <section className="settings">
          <h1>{t.settings.title}</h1>
          <nav aria-label={t.settings.title} className="dc-tabs-nav">
            <NavLink to="/setari/profil" className="dc-tab-link">
              <Icon name="user" />
              {t.settings.profileTab}
            </NavLink>
            <NavLink to="/setari/securitate" className="dc-tab-link">
              <Icon name="shield" />
              {t.settings.securityTab}
            </NavLink>
          </nav>
          <SettingsTopbar />
          {security && <SecurityStatus />}
          <div className="dc-page-card">
            <Outlet />
          </div>
        </section>
      )}
    </WorkspaceShell>
  );
}
function SettingsTopbar() {
  const security = useLocation().pathname.startsWith('/setari/securitate');
  return (
    <header className="settings-topbar">
      <div>
        <h2>{security ? t.settings.securityTitle : t.settings.profileTitle}</h2>
        <p className="muted">{security ? t.settings.securityDescription : t.settings.autosave}</p>
      </div>
      <SaveBadge />
    </header>
  );
}
function Unavailable({ storage = false }: { storage?: boolean }) {
  return (
    <Entry
      title={storage ? t.errors.unknown : t.lock.offlineFirstTitle}
      hint={storage ? t.access.storage : t.access.firstOffline}
    >
      <Button onPress={() => void boot()}>{t.common.retry}</Button>
    </Entry>
  );
}
export const routes: RouteObject[] = [
  {
    element: <AuthGate />,
    children: [
      { path: 'autentificare', element: <LoginScreen /> },
      { path: 'inregistrare', element: <RegisterScreen /> },
      { path: 'inregistrare/verificare', element: <VerifyEmailScreen /> },
      { path: 'inregistrare/2fa', element: <Setup2faScreen /> },
      { path: 'inregistrare/coduri', element: <ResumeBackup /> },
      { path: 'inregistrare/kit-recuperare', element: <KitStep /> },
      { path: 'inregistrare/pin', element: <SetPinScreen /> },
      { path: 'deblocare', element: <UnlockScreen /> },
      { path: 'recuperare', element: <ForgotPasswordScreen /> },
      { path: '2fa-pierdut', element: <Lost2faScreen /> },
      { path: 'offline-prima-autentificare', element: <Unavailable /> },
      { path: 'indisponibil', element: <Unavailable storage /> },
      {
        path: 'biblioteca',
        element: <LibraryScreen />,
        children: [{ path: ':clientId', element: <DossierScreen /> }],
      },
      {
        path: 'dosare/:clientId',
        element: <LegacyDossierRedirect />,
      },
      {
        path: 'protocoale/:sessionId',
        element: <ProtocolScreen />,
      },
      {
        path: 'calendar',
        element: <CalendarScreen />,
      },
      {
        path: 'rapoarte',
        children: [
          { index: true, element: <ReportsDashboardPlaceholder /> },
          { path: 'financiar', element: <FinancialScreen /> },
        ],
      },
      {
        path: 'financiar',
        element: <Navigate to="/rapoarte/financiar" replace />,
      },
      {
        path: 'setari',
        element: <SettingsLayout />,
        children: [
          { index: true, element: <Navigate to="/setari/profil" replace /> },
          { path: 'profil', element: <ProfileScreen /> },
          { path: 'securitate', element: <SecurityScreen /> },
        ],
      },
      { path: '*', element: <Navigate to="/biblioteca" replace /> },
    ],
  },
];
export function createAppRouter() {
  return createBrowserRouter(routes);
}
