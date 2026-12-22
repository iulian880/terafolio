import { Link } from 'react-router';
import { PUBLIC_PAGES } from '@dc/shared';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import { QuickFeedback } from '../analytics/QuickFeedback';
import { ContactLinks } from '../contact/ContactLinks';
import { LegalLinks } from '../legal/LegalLinks';
import { InstallApp } from './InstallApp';
import './help.css';

const guides = [
  ['/ghid/ajutor', 'Întrebări frecvente', 'info'],
  ['/ghid/noutati', 'Noutăți', 'bookmark'],
  ['/ghid/stare-serviciu', 'Starea serviciului', 'activity'],
] as const;

/** Everything a therapist may look for when something is unclear. */
export function HelpScreen() {
  return (
    <section className="preferences help">
      <div className="help-contact">
        <h3>Scrie-⁠mi sau sună-⁠mă</h3>
        <p>{t.contact.hint}</p>
        <ContactLinks />
      </div>
      <nav className="rows" aria-label="Resurse">
        {guides.map(([href, label, icon]) => (
          <a key={href} target="_blank" rel="noopener noreferrer" href={href}>
            <Icon name={icon} />
            {label}
            <Icon name="externalLink" />
          </a>
        ))}
      </nav>
      <InstallApp />
      <QuickFeedback />
      <div className="help-legal">
        <p>
          Terafolio numără trasee scurte între ecrane, fără a le lega de cont. În timp real,
          administratorul vede ce ecrane folosește fiecare cont sub un număr temporar. Poți opri
          raportarea din browser prin Do Not Track sau Global Privacy Control.{' '}
          <Link to={PUBLIC_PAGES.privacy}>Cum folosim statisticile</Link>
        </p>
        <LegalLinks />
      </div>
    </section>
  );
}
