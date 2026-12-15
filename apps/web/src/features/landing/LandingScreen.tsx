import { Link } from 'react-router';
import { t } from '../../text/ro';
import { BINDERS, LANDING } from './landing-text';
import { Shelf } from './Shelf';
import './landing.css';

function Brand() {
  return (
    <span className="lp-brand">
      <img src="/icons/icon.svg" width="36" height="36" alt="" />
      {t.app.name}
    </span>
  );
}

/** First screen for a device that never had an account (design: „Raftul cu dosare”). */
export function LandingScreen() {
  return (
    <div className="lp">
      <header className="lp-top">
        <Brand />
        <Link to="/autentificare" className="lp-link">
          {LANDING.login}
        </Link>
      </header>

      <main>
        <section className="lp-hero" aria-labelledby="lp-title">
          <div className="lp-copy">
            <h1 id="lp-title">
              {LANDING.headlineLead}{' '}
              <em>
                <span className="lp-keep">{LANDING.headlineRestKeep}</span>
                {LANDING.headlineRest}
              </em>
            </h1>
            <p className="lp-lead">{LANDING.lead}</p>
            <div className="lp-actions">
              <Link to="/inregistrare" className="dc-btn dc-btn-primary dc-btn-lg lp-cta">
                {LANDING.cta}
              </Link>
              <a href="#protectie" className="lp-link">
                {LANDING.protectLink}
              </a>
            </div>
            <p className="lp-beta">{LANDING.beta}</p>
            <ul className="lp-guarantees">
              {LANDING.guarantees.map((item) => (
                <li key={item.lead}>
                  <strong>{item.lead}</strong> {item.rest}
                </li>
              ))}
              <li>{LANDING.author}</li>
            </ul>
          </div>
          <div className="lp-cloth">
            <h2>{LANDING.shelfTitle}</h2>
            <Shelf binders={BINDERS} label={LANDING.shelfLabel} />
            <p className="lp-cloth-hint">{LANDING.shelfHint}</p>
          </div>
        </section>

        <section className="lp-band lp-features" aria-labelledby="lp-features">
          <div className="lp-band-head">
            <h2 id="lp-features">{LANDING.features.title}</h2>
            <p>{LANDING.features.intro}</p>
          </div>
          <dl className="lp-index">
            {LANDING.features.items.map((item) => (
              <div key={item.title}>
                <dt>{item.title}</dt>
                <dd>{item.body}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="protectie" className="lp-band lp-protect" aria-labelledby="lp-protect">
          <div className="lp-band-head">
            <h2 id="lp-protect">{LANDING.protection.title}</h2>
            <p>{LANDING.protection.intro}</p>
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

        <section className="lp-band lp-free" aria-labelledby="lp-free">
          <div>
            <h2 id="lp-free">{LANDING.free.title}</h2>
            <p>{LANDING.free.body}</p>
          </div>
          <p className="lp-author">{LANDING.author}</p>
        </section>

        <section className="lp-band lp-closing" aria-labelledby="lp-closing">
          <h2 id="lp-closing">{LANDING.closing.title}</h2>
          <p>{LANDING.closing.body}</p>
          <div className="lp-actions">
            <Link to="/inregistrare" className="dc-btn dc-btn-primary dc-btn-lg lp-cta">
              {LANDING.cta}
            </Link>
            <Link to="/autentificare" className="lp-link">
              {LANDING.login}
            </Link>
          </div>
          <p className="lp-beta">{LANDING.beta}</p>
        </section>
      </main>

      <footer className="lp-foot">
        <Brand />
        <span>{LANDING.footer}</span>
      </footer>
    </div>
  );
}
