import { NavLink, Outlet } from 'react-router';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import './reports.css';

export function ReportsLayout() {
  return (
    <WorkspaceShell>
      <section className="dc-page-card dc-reports">
        <header className="dc-reports-header">
          <div>
            <h1>{t.reports.title}</h1>
            <p className="muted">{t.reports.subtitle}</p>
          </div>
          <nav aria-label={t.reports.title} className="dc-reports-tabs">
            <NavLink to="/rapoarte" end className="dc-reports-tab">
              <Icon name="barChart" className="dc-icon-sm" />
              {t.reports.tabs.dashboard}
            </NavLink>
            <NavLink to="/rapoarte/financiar" className="dc-reports-tab">
              <Icon name="wallet" className="dc-icon-sm" />
              {t.reports.tabs.financial}
            </NavLink>
          </nav>
        </header>
        <Outlet />
      </section>
    </WorkspaceShell>
  );
}
