import { Link } from 'react-router';
import { PUBLIC_PAGES, type ResourceId } from '@terafolio/shared';
import { Icon } from '../../ui';
import { t } from '../../text/ro';
import { ContactLinks } from '../contact/ContactLinks';
import { LegalLinks } from '../legal/LegalLinks';
import { LANDING } from './landing-text';
import { siteAction } from './site-events';
import './landing.css';
import './resources.css';

function Brand() {
  return (
    <span className="lp-brand">
      <img src="/icons/icon.svg" width="36" height="36" alt="" />
      {t.app.name}
    </span>
  );
}

export function PublicHeader({ current }: { current?: ResourceId }) {
  return (
    <header className="lp-top">
      {current ? (
        <Link to={PUBLIC_PAGES.home}>
          <Brand />
        </Link>
      ) : (
        <Brand />
      )}
      <nav aria-label="Resurse">
        <Link aria-current={current === 'help' ? 'page' : undefined} to={PUBLIC_PAGES.help}>
          Ajutor
        </Link>
        <Link aria-current={current === 'updates' ? 'page' : undefined} to={PUBLIC_PAGES.updates}>
          Ce e nou
        </Link>
        <Link aria-current={current === 'status' ? 'page' : undefined} to={PUBLIC_PAGES.status}>
          Stare serviciu
        </Link>
      </nav>
      <Link to="/autentificare" className="lp-link" onClick={() => siteAction('signin')}>
        {LANDING.login} <Icon name="chevronRight" />
      </Link>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="lp-foot">
      <Brand />
      <ContactLinks />
      <LegalLinks />
      <span>{LANDING.footer}</span>
    </footer>
  );
}

export function DemoLink() {
  return (
    <Link className="tf-btn tf-btn-lg tf-btn-secondary lp-demo-link" to={PUBLIC_PAGES.demo}>
      <Icon name="library" /> Încearcă demo
    </Link>
  );
}
