import {
  NavLink,
  Navigate,
  Outlet,
  createBrowserRouter,
  type RouteObject,
} from 'react-router';
import { AppShell } from './shell/AppShell';
import { t } from './text/ro';
import { Icon } from './ui/Icons';

function ShellLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function SettingsLayout() {
  return (
    <section>
      <h1 className="dc-page-title">{t.settings.title}</h1>
      <p className="dc-page-subtitle">{t.settings.subtitle}</p>
      <nav aria-label={t.settings.title} className="dc-tabs-nav">
        <NavLink to="/setari/profil" className="dc-tab-link">
          <Icon name="user" className="dc-icon-sm" />
          <span>{t.settings.profileTab}</span>
        </NavLink>
        <NavLink to="/setari/securitate" className="dc-tab-link">
          <Icon name="shield" className="dc-icon-sm" />
          <span>{t.settings.securityTab}</span>
        </NavLink>
      </nav>
      <div className="dc-page-card">
        <Outlet />
      </div>
    </section>
  );
}

function SettingsProfilePlaceholder() {
  return (
    <div>
      <h2>{t.settings.profileTitle}</h2>
      <p className="dc-page-subtitle">{t.settings.profileDescription}</p>
    </div>
  );
}

function SettingsSecurityPlaceholder() {
  return (
    <div>
      <h2>{t.settings.securityTitle}</h2>
      <p className="dc-page-subtitle">{t.settings.securityDescription}</p>
    </div>
  );
}

function AuthPlaceholder({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <main className="dc-auth-page">
      <div className="dc-card">
        <h1 className="dc-page-title">{title}</h1>
        <p className="dc-page-subtitle">{subtitle}</p>
      </div>
    </main>
  );
}

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <ShellLayout />,
    children: [
      { index: true, element: <Navigate to="/setari/profil" replace /> },
      {
        path: 'setari',
        element: <SettingsLayout />,
        children: [
          { index: true, element: <Navigate to="/setari/profil" replace /> },
          { path: 'profil', element: <SettingsProfilePlaceholder /> },
          { path: 'securitate', element: <SettingsSecurityPlaceholder /> },
        ],
      },
    ],
  },
  {
    path: '/autentificare',
    element: <AuthPlaceholder title={t.auth.loginTitle} subtitle={t.auth.loginSubtitle} />,
  },
  {
    path: '/inregistrare',
    element: <AuthPlaceholder title={t.auth.registerTitle} subtitle={t.auth.registerSubtitle} />,
  },
  {
    path: '/deblocare',
    element: <AuthPlaceholder title={t.lock.title} subtitle={t.lock.subtitle} />,
  },
  {
    path: '/recuperare',
    element: <AuthPlaceholder title={t.recovery.title} subtitle={t.recovery.subtitle} />,
  },
  {
    path: '/2fa-pierdut',
    element: (
      <AuthPlaceholder title={t.recovery.lostTotpTitle} subtitle={t.recovery.lostTotpSubtitle} />
    ),
  },
  {
    path: '/offline-prima-autentificare',
    element: (
      <AuthPlaceholder
        title={t.lock.offlineFirstTitle}
        subtitle={t.lock.offlineFirstDescription}
      />
    ),
  },
  {
    path: '*',
    element: <Navigate to="/setari/profil" replace />,
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
