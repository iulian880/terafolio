import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { PUBLIC_PAGES } from '@dc/shared';
import { Brand } from './LandingScreen';
import { type GuideId, guides, guideIds } from './guides';
import { LegalLinks } from '../legal/LegalLinks';
import { siteAction, useSiteView } from './site-events';

export function GuideScreen({ id }: { id: GuideId }) {
  const guide = guides[id];
  useSiteView();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [id]);
  return (
    <div className="lp">
      <header className="lp-top">
        <Link to={PUBLIC_PAGES.home}>
          <Brand />
        </Link>
        <Link className="lp-link" to="/autentificare" onClick={() => siteAction('signin')}>
          Am deja cont
        </Link>
      </header>
      <main className="lp-guide">
        <article>
          <p className="lp-kicker">Ghid pentru cabinet</p>
          <h1 tabIndex={-1} ref={title}>
            {guide.title}
          </h1>
          <p className="lp-lead">{guide.description}</p>
          {guide.sections.map(([heading, body], i) => (
            <section key={heading}>
              <h2>
                <span>{String(i + 1).padStart(2, '0')}</span>
                {heading}
              </h2>
              <p>{body}</p>
            </section>
          ))}
        </article>
        <div className="lp-actions">
          <Link
            to="/inregistrare"
            className="dc-btn dc-btn-primary dc-btn-lg lp-cta"
            onClick={() => siteAction('start_guide')}
          >
            Creează cont gratuit
          </Link>
          <Link to={PUBLIC_PAGES.home} className="lp-link">
            Descoperă Terafolio
          </Link>
        </div>
        <nav aria-label="Alte ghiduri">
          {guideIds
            .filter((key) => key !== id)
            .map((key) => (
              <Link key={key} className="lp-link" to={PUBLIC_PAGES[key]}>
                {guides[key].title}
              </Link>
            ))}
        </nav>
      </main>
      <footer className="lp-foot">
        <Brand />
        <LegalLinks />
      </footer>
    </div>
  );
}
