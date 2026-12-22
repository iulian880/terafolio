import { NavLink, Outlet } from 'react-router';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import './reports.css';

export function ReportsLayout() {
  return (
    <WorkspaceShell>
      <section className="dc-reports">
        <header className="dc-reports-header">
          <h1>{t.reports.title}</h1>
          <nav aria-label={t.reports.title} className="segments" data-glide="reports">
            <NavLink to="/rapoarte" end>
              {t.reports.tabs.dashboard}
            </NavLink>
            <NavLink to="/rapoarte/financiar">{t.reports.tabs.financial}</NavLink>
          </nav>
        </header>
        <Outlet />
      </section>
    </WorkspaceShell>
  );
}
