import { useState } from 'react';
import { Link } from 'react-router';
import { t } from '../../text/ro';
import { acceptTerms } from '../auth/auth-state';
import { Entry, Form, useAction } from '../forms';
import { LegalConsent } from './LegalConsent';
import { legalVersionLabel } from './legal-meta';

/** After unlocking: the account must accept the documents in force before the workspace opens. */
export function TermsUpdateScreen() {
  const [terms, setTerms] = useState(false),
    [express, setExpress] = useState(false);
  const action = useAction();
  return (
    <Entry
      title={t.legal.update.title}
      hint={t.legal.update.hint(legalVersionLabel())}
      legal={false}
    >
      <Form
        action={action}
        submit={acceptTerms}
        label={t.legal.update.submit}
        disabled={!terms || !express}
      >
        <LegalConsent terms={terms} express={express} onTerms={setTerms} onExpress={setExpress} />
      </Form>
      <section className="legal-decline" aria-labelledby="legal-decline-title">
        <h2 id="legal-decline-title">{t.legal.update.declineTitle}</h2>
        <p>{t.legal.update.decline}</p>
        <div className="legal-decline-links">
          <Link to="/setari/backup">{t.legal.update.backup}</Link>
          <Link to="/setari/cont">{t.legal.update.deleteAccount}</Link>
        </div>
      </section>
    </Entry>
  );
}
