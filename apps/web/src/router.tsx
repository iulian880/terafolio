import { ProtocolScreen } from './features/protocol/ProtocolScreen';
import { useEffect } from 'react';
import { reportRenderError } from './features/analytics/monitoring';
import { PUBLIC_PAGES, resourceIds } from '@dc/shared';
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
import { DashboardScreen } from './features/reports/DashboardScreen';
import { ReportsLayout } from './features/reports/ReportsLayout';
import { ProfileScreen } from './features/settings/ProfileScreen';
import { SecurityScreen } from './features/settings/SecurityScreen';
import { BackupScreen } from './features/settings/BackupScreen';
import { DeleteAccountScreen } from './features/settings/DeleteAccountScreen';
import { ServerViewScreen } from './features/settings/ServerViewScreen';
import { SaveBadge } from './features/settings/SettingsStatus';
import { ContactLinks } from './features/contact/ContactLinks';
import { LegalLinks } from './features/legal/LegalLinks';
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
    description: t.settings.autosave,
  },
  {
    path: 'securitate',
    icon: 'shield',
    tab: t.settings.securityTab,
    row: t.settings.securityRow,
    hint: t.settings.securityRowHint,
    title: t.settings.securityTitle,
    description: t.settings.securityDescription,
  },
  {
    path: 'backup',
    icon: 'download',
    tab: t.settings.backupTab,
    row: t.settings.backupRow,
    hint: t.settings.backupRowHint,
    title: t.settings.backupTitle,
    description: t.settings.backupDescription,
  },
  {
    path: 'cont',
    icon: 'trash',
    tab: t.settings.accountTab,
    row: t.settings.accountRow,
    hint: t.settings.accountRowHint,
    title: t.settings.accountTitle,
    description: t.settings.accountDescription,
  },
  {
    path: 'server',
    icon: 'eye',
    tab: t.settings.serverTitle,
    row: t.settings.serverTitle,
    hint: t.settings.serverDescription,
    title: t.settings.serverTitle,
    description: t.settings.serverDescription,
    hidden: true,
  },
] as const satisfies readonly {
  path: string;
  icon: IconName;
  tab: string;
  row: string;
  hint: string;
  title: string;
  description: string;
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
  return (
    <WorkspaceShell>
      {desktop ? (
        <section className="settings settings-split">
          <aside className="settings-master">
            <h1>{t.settings.title}</h1>
            <nav aria-label={t.settings.title} className="settings-sections">
              {NAV_SECTIONS.map((section) => (
                <NavLink key={section.path} to={'/setari/' + section.path} className="settings-row">
                  <Icon name={section.icon} />
                  <span>
                    <strong>{section.row}</strong>
                    <small>{section.hint}</small>
                  </span>
                  <Icon name="chevronRight" className="dc-icon-sm" />
                </NavLink>
              ))}
            </nav>
            <SettingsContact />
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
            {NAV_SECTIONS.map((section) => (
              <NavLink key={section.path} to={'/setari/' + section.path} className="dc-tab-link">
                <Icon name={section.icon} />
                {section.tab}
              </NavLink>
            ))}
          </nav>
          <SettingsTopbar />
          <div className="dc-page-card">
            <Outlet />
          </div>
          <SettingsContact />
        </section>
      )}
    </WorkspaceShell>
  );
}
function SettingsContact() {
  return (
    <section className="settings-contact" aria-labelledby="settings-contact-title">
      <h2 id="settings-contact-title">{t.contact.title}</h2>
      <p>{t.contact.hint}</p>
      <ContactLinks />
      <p>
        Terafolio numără trasee scurte între ecrane, fără a le lega de cont. În timp real,
        administratorul vede ce ecrane folosește fiecare cont sub un număr temporar. Poți opri
        raportarea din browser prin Do Not Track sau Global Privacy Control.{' '}
        <NavLink to="/confidentialitate">Cum folosim statisticile</NavLink>
      </p>
      <LegalLinks />
    </section>
  );
}
function SettingsTopbar() {
  const section = useSettingsSection();
  return (
    <header className="settings-topbar">
      <div>
        <h2>{section.title}</h2>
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
          { path: 'financiar', element: <FinancialScreen embedded /> },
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
          { path: 'backup', element: <BackupScreen /> },
          { path: 'cont', element: <DeleteAccountScreen /> },
          { path: 'server', element: <ServerViewScreen /> },
        ],
      },
      { path: '*', element: <Navigate to={HOME_PATH} replace /> },
    ],
  },
];
export function createAppRouter() {
  return createBrowserRouter(routes);
}
