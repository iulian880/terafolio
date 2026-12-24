import { t } from '../../text/ro';
import { EXPRESS_CLAUSES_SECTION, LEGAL_PATHS, type LegalDocId } from './legal-meta';

const DOCS: readonly [LegalDocId, string][] = [
  ['termeni', t.legal.termsLink],
  ['acord-prelucrare', t.legal.dpa],
  ['confidentialitate', t.legal.privacy],
];

/**
 * The documents to read, then two separate boxes: the terms with the processing agreement, and
 * the clauses the Civil Code (art. 1203) only enforces when accepted expressly. Nothing is
 * pre-checked; the form stays disabled until both are ticked.
 */
export function LegalConsent({
  terms,
  express,
  onTerms,
  onExpress,
}: {
  terms: boolean;
  express: boolean;
  onTerms: (accepted: boolean) => void;
  onExpress: (accepted: boolean) => void;
}) {
  return (
    <div className="legal-consent">
      <p className="legal-consent-docs">{t.legal.consentDocs}</p>
      <ul className="tf-legal-links">
        {DOCS.map(([id, name]) => (
          <li key={id}>
            <a href={LEGAL_PATHS[id]} target="_blank" rel="noopener">
              {name}
            </a>
          </li>
        ))}
      </ul>
      <label className="check consent">
        <input
          type="checkbox"
          name="terms"
          required
          checked={terms}
          onChange={(e) => onTerms(e.currentTarget.checked)}
        />
        <span>{t.legal.consentTerms}</span>
      </label>
      <label className="check consent">
        <input
          type="checkbox"
          name="express-clauses"
          required
          checked={express}
          onChange={(e) => onExpress(e.currentTarget.checked)}
        />
        <span>{t.legal.consentExpress(EXPRESS_CLAUSES_SECTION)}</span>
      </label>
    </div>
  );
}
