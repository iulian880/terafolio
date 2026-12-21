import { useState } from 'react';
import { Link } from 'react-router';
import { PUBLIC_PAGES } from '@dc/shared';
import { GuideList } from './GuideList';
import { siteAction, useSiteView } from './site-events';
import { Icon } from '../../ui';
import { t } from '../../text/ro';
import { BINDERS, LANDING, type BinderId } from './landing-text';
import { BinderArt, Shelf, binderTabId } from './Shelf';
import { ContactLinks } from '../contact/ContactLinks';
import { DemoLink, PublicFooter, PublicHeader } from './PublicChrome';

/** First screen for a device that never had an account (design: „Raftul cu dosare”). */
export function LandingScreen() {
  useSiteView();
  const [selected, setSelected] = useState<BinderId>('protocol');
  const spine = (id: BinderId) => BINDERS.find((b) => b.id === id)?.spine ?? '';
  function choose(id: BinderId) {
    setSelected(id);
    siteAction(`binder_${id}`);
  }
  function openFromContents(id: BinderId) {
    choose(id);
    // Focus moves to the binder's spine, which also brings the shelf into view.
    requestAnimationFrame(() => document.getElementById(binderTabId(id))?.focus());
  }

  return (
    <div className="lp">
      <PublicHeader />

      <main>
        <section className="lp-hero" aria-labelledby="lp-title">
          <div className="lp-copy">
            <p className="lp-kicker">Aplicație pentru psihoterapeuți</p>
            <h1 id="lp-title">
              {LANDING.headlineLead}{' '}
              <em>
                <span className="lp-keep">{LANDING.headlineRestKeep}</span>
                {LANDING.headlineRest}
              </em>
            </h1>
            <p className="lp-lead">{LANDING.lead}</p>
            <div className="lp-actions">
              <Link
                to="/inregistrare"
                className="dc-btn dc-btn-primary dc-btn-lg lp-cta"
                onClick={() => siteAction('start_top')}
              >
                {LANDING.cta}
              </Link>
              <DemoLink />
            </div>
            <p className="lp-beta">{LANDING.beta}</p>
          </div>
          <div className="lp-cloth">
            <h2>{LANDING.shelfTitle}</h2>
            <Shelf
              binders={BINDERS}
              label={LANDING.shelfLabel}
              selected={selected}
              onSelect={choose}
            />
            <p className="lp-cloth-hint">{LANDING.shelfHint}</p>
          </div>
          <ul className="lp-guarantees">
            {LANDING.guarantees.map((item) => (
              <li key={item.lead}>
                <strong>{item.lead}</strong> {item.rest}
              </li>
            ))}
            <li>
              <a href="#protectie" className="lp-link" onClick={() => siteAction('protection')}>
                <Icon name="shield" /> {LANDING.protectLink}
              </a>
            </li>
          </ul>
        </section>

        <section className="lp-band lp-features" aria-labelledby="lp-features">
          <div className="lp-band-head">
            <h2 id="lp-features">{LANDING.features.title}</h2>
            <p>{LANDING.features.intro}</p>
          </div>
          <ol className="lp-sheet lp-contents" aria-label={LANDING.features.contentsLabel}>
            {LANDING.features.contents.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`lp-c-${item.id}`}
                  onClick={() => openFromContents(item.id)}
                >
                  <strong>{spine(item.id)}</strong>
                  <span>{item.body}</span>
                  <Icon name="chevronRight" />
                </button>
              </li>
            ))}
          </ol>
        </section>

        <section id="protectie" className="lp-band lp-protect" aria-labelledby="lp-protect">
          <div className="lp-protect-lead">
            <div className="lp-band-head">
              <h2 id="lp-protect">{LANDING.protection.title}</h2>
              <p>{LANDING.protection.intro}</p>
            </div>
            <div className="lp-sheet lp-cipher-sheet" aria-hidden="true">
              <BinderArt id="securitate" />
            </div>
          </div>
          <dl className="lp-ledger">
            {LANDING.protection.facts.map((fact) => (
              <div key={fact.title}>
                <dt>{fact.title}</dt>
                <dd>{fact.body}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="lp-band" aria-label="Resurse pentru cabinet">
          <GuideList />
          <Link to={PUBLIC_PAGES.help} className="lp-link lp-find-help">
            <Icon name="search" /> Caută în centrul de ajutor
          </Link>
        </section>

        <section className="lp-band lp-free" aria-labelledby="lp-free">
          <div className="lp-sheet lp-note">
            <h2 id="lp-free">{LANDING.free.title}</h2>
            <p>{LANDING.free.body}</p>
            <p className="lp-sign">{LANDING.author}</p>
            <p className="lp-contact">
              {t.contact.write} <ContactLinks />
            </p>
          </div>
        </section>

        <section className="lp-band lp-closing" aria-labelledby="lp-closing">
          <h2 id="lp-closing">{LANDING.closing.title}</h2>
          <p>{LANDING.closing.body}</p>
          <div className="lp-actions">
            <Link
              to="/inregistrare"
              className="dc-btn dc-btn-primary dc-btn-lg lp-cta"
              onClick={() => siteAction('start_bottom')}
            >
              {LANDING.cta}
            </Link>
            <Link to="/autentificare" className="lp-link" onClick={() => siteAction('signin')}>
              {LANDING.login}
            </Link>
          </div>
          <p className="lp-beta">{LANDING.beta}</p>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
