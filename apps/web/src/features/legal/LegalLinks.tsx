import { Link } from 'react-router';
import { t } from '../../text/ro';
import { LEGAL_IDS, LEGAL_PATHS, LEGAL_TITLES, type LegalDocId } from './legal-meta';

/**
 * Links to the legal documents. `newTab` keeps a form the person is filling in open in this tab
 * (sign-in and onboarding screens).
 */
export function LegalLinks({
  newTab = false,
  exclude,
  label = t.legal.heading,
}: {
  newTab?: boolean;
  exclude?: LegalDocId;
  label?: string;
}) {
  return (
    <nav className="dc-legal-links" aria-label={label}>
      {LEGAL_IDS.filter((id) => id !== exclude).map((id) => (
        <Link
          key={id}
          to={LEGAL_PATHS[id]}
          {...(newTab ? { target: '_blank', rel: 'noopener' } : {})}
        >
          {LEGAL_TITLES[id]}
        </Link>
      ))}
    </nav>
  );
}
