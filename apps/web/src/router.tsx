import { ProtocolScreen } from './features/protocol/ProtocolScreen';
import { useEffect } from 'react';
import { reportRenderError } from './features/analytics/monitoring';
import { PUBLIC_PAGES, resourceIds } from '@terafolio/shared';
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
import { Button, Icon, type IconName } from './ui';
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
import { TodayScreen } from './features/today/TodayScreen';
import { HOME_PATH } from './shell/nav';
import { animateRoutes } from './shell/route-motion';
import { DashboardScreen } from './features/reports/DashboardScreen';
import { ReportsLayout } from './features/reports/ReportsLayout';
import { AgreementSettings } from './features/agreement/AgreementSettings';
import { ProfileScreen } from './features/settings/ProfileScreen';
import { AppearanceSettings } from './features/settings/AppearanceSettings';
import { HelpScreen } from './features/settings/HelpScreen';
import { SecurityScreen } from './features/settings/SecurityScreen';
import { BackupScreen } from './features/settings/BackupScreen';
import { DeleteAccountScreen } from './features/settings/DeleteAccountScreen';
import { ServerViewScreen } from './features/settings/ServerViewScreen';
import { SaveBadge } from './features/settings/SettingsStatus';
import './features/settings/settings.css';
import { TermsUpdateScreen } from './features/legal/TermsUpdateScreen';
import { LEGAL_PATHS, TERMS_UPDATE_ROUTE } from './features/legal/legal-meta';

// Function form: the object form clears its loaded property on the shared `lazy` object, so a
// second router built from the same `routes` (tests) would lose the route.
const loadLegalScreen = async () => ({
  Component: (await import('./features/legal/LegalScreen')).LegalScreen,
});

function LegacyDossierRedirect() {
  const { clientId } = useParams();
  return <Navigate to={`/biblioteca/${encodeURIComponent(clientId ?? '')}`} replace />;
}

const SETTINGS_SECTIONS = [
  {
    path: 'profil',
    icon: 'user',
    tab: t.settings.profileTab,
    row: t.settings.profileRow,
    hint: t.settings.profileRowHint,
    title: t.settings.profileTitle,
  },
  {
    path: 'aspect',
    icon: 'image',
    tab: t.settings.lookTab,
    row: t.settings.lookRow,
    hint: t.settings.lookRowHint,
    title: t.settings.lookTitle,
  },
  {
    path: 'securitate',
    icon: 'shield',
    tab: t.settings.securityTab,
    row: t.settings.securityRow,
    hint: t.settings.securityRowHint,
    title: t.settings.securityTitle,
  },
  {
    path: 'backup',
    icon: 'download',
    tab: t.settings.backupTab,
    row: t.settings.backupRow,
    hint: t.settings.backupRowHint,
    title: t.settings.backupTitle,
  },
  {
    path: 'ajutor',
    icon: 'info',
    tab: t.settings.helpTab,
    row: t.settings.helpRow,
    hint: t.settings.helpRowHint,
    title: t.settings.helpTitle,
  },
  {
    path: 'cont',
    icon: 'trash',
    tab: t.settings.accountTab,
    row: t.settings.accountRow,
    hint: t.settings.accountRowHint,
    title: t.settings.accountTitle,
    hidden: true,
  },
  {
    path: 'server',
    icon: 'eye',
    tab: t.settings.serverTitle,
    row: t.settings.serverTitle,
    hint: t.settings.serverDescription,
    title: t.settings.serverTitle,
    hidden: true,
  },
  {
    path: 'acord',
    icon: 'edit',
    tab: t.settings.agreementTitle,
    row: t.settings.agreementTitle,
    hint: t.settings.agreementTitle,
    title: t.settings.agreementTitle,
    hidden: true,
  },
] as const satisfies readonly {
  path: string;
  icon: IconName;
  tab: string;
  row: string;
  hint: string;
  title: string;
  /** Reached through links, not listed in the settings navigation. */
  hidden?: boolean;
}[];

const NAV_SECTIONS = SETTINGS_SECTIONS.filter((section) => !('hidden' in section));

function useSettingsSection() {
  const pathname = useLocation().pathname;
  return (
    SETTINGS_SECTIONS.find((section) => pathname.startsWith('/setari/' + section.path)) ??
    SETTINGS_SECTIONS[0]
  );
}

function SettingsLayout() {
  const desktop = useMediaQuery('(min-width: 1024px)');
  const section = useSettingsSection();
  const content = (
    <div className="settings-detail">
      <header className="settings-topbar">
        <h2 className={desktop || 'hidden' in section ? undefined : 'sr-only'}>{section.title}</h2>
        <SaveBadge quiet />
      </header>
      <div className="tf-page-card">
        <Outlet />
      </div>
    </div>
  );
  return (
    <WorkspaceShell>
      {desktop ? (
        <section className="settings settings-split">
          <aside className="settings-master">
            <h1>{t.settings.title}</h1>
            <nav aria-label={t.settings.title} className="settings-sections" data-glide="settings">
              {NAV_SECTIONS.map((item) => (
                <NavLink key={item.path} to={'/setari/' + item.path} className="settings-row">
                  <Icon name={item.icon} />
                  <span>
                    <strong>{item.row}</strong>
                    <small>{item.hint}</small>
                  </span>
                </NavLink>
              ))}
            </nav>
          </aside>
          {content}
        </section>
      ) : (
        <section className="settings">
          <h1>{t.settings.title}</h1>
          <nav
            aria-label={t.settings.title}
            className="segments settings-tabs"
            data-glide="settings"
          >
            {NAV_SECTIONS.map((item) => (
              <NavLink key={item.path} to={'/setari/' + item.path}>
                <Icon name={item.icon} />
                {item.tab}
              </NavLink>
            ))}
          </nav>
          {content}
        </section>
      )}
    </WorkspaceShell>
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
/** Any render error or a page chunk that fails to load: say so in Romanian and offer a reload. */
function RouteError() {
  useEffect(reportRenderError, []);
  return (
    <Entry title={t.crash.title} hint={t.crash.hint}>
      <Button onPress={() => window.location.reload()}>{t.crash.reload}</Button>
    </Entry>
  );
}
export const routes: RouteObject[] = [
  {
    path: '/portal',
    lazy: async () => ({ Component: (await import('./features/portal/PortalPage')).PortalPage }),
  },
  {
    path: '/calendar/google',
    lazy: async () => ({
      Component: (await import('./features/calendar/bridge/GoogleReturn')).GoogleReturn,
    }),
  },
  {
    path: '/calendar/propunere',
    lazy: async () => ({
      Component: (await import('./features/calendar/AppointmentProposal')).AppointmentProposal,
    }),
  },
  {
    element: <AuthGate />,
    errorElement: <RouteError />,
    children: [
      {
        path: 'bun-venit',
        lazy: {
          Component: async () => (await import('./features/landing/LandingScreen')).LandingScreen,
        },
      },
      { path: 'autentificare', element: <LoginScreen /> },
      ...resourceIds.map((id) => ({
        path: PUBLIC_PAGES[id].slice(1),
        lazy: async () => {
          const { GuideScreen } = await import('./features/landing/GuideScreen');
          return { element: <GuideScreen id={id} /> };
        },
      })),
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
      ...Object.values(LEGAL_PATHS).map((path) => ({ path: path.slice(1), lazy: loadLegalScreen })),
      { path: TERMS_UPDATE_ROUTE.slice(1), element: <TermsUpdateScreen /> },
      { path: HOME_PATH.slice(1), element: <TodayScreen /> },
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
        path: 'setari/conturi-online',
        lazy: {
          Component: async () =>
            (await import('./features/settings/OnlineAccountsScreen')).OnlineAccountsScreen,
        },
      },
      {
        path: 'setari/statistici',
        lazy: {
          Component: async () =>
            (await import('./features/analytics/AnalyticsScreen')).AnalyticsScreen,
        },
      },
      {
        path: 'rapoarte',
        element: <ReportsLayout />,
        children: [
          { index: true, element: <DashboardScreen /> },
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
          { path: 'aspect', element: <AppearanceSettings /> },
          { path: 'securitate', element: <SecurityScreen /> },
          { path: 'backup', element: <BackupScreen /> },
          { path: 'ajutor', element: <HelpScreen /> },
          { path: 'cont', element: <DeleteAccountScreen /> },
          { path: 'server', element: <ServerViewScreen /> },
          { path: 'acord', element: <AgreementSettings /> },
        ],
      },
      { path: '*', element: <Navigate to={HOME_PATH} replace /> },
    ],
  },
];
export function createAppRouter() {
  return animateRoutes(createBrowserRouter(routes));
}
