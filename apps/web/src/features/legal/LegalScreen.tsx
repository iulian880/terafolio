import { useEffect, useRef, useState } from 'react';
import { PRIVACY_NOTICE_VERSION } from '@terafolio/shared';
import { Link, useLocation, useNavigate } from 'react-router';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { ContactLinks } from '../contact/ContactLinks';
import { LegalLinks } from './LegalLinks';
import { LEGAL_DOCS, type LegalBlock, type LegalDoc, type LegalSection } from './legal-docs';
import { legalDocAt, legalVersionLabel, type LegalDocId } from './legal-meta';
import './legal.css';
import { useSiteView } from '../landing/site-events';

/** A legal document, the same page for visitors and for an unlocked workspace. */
export function LegalScreen() {
  useSiteView();
  const id = legalDocAt(useLocation().pathname) ?? 'termeni';
  return <LegalDocument key={id} id={id} />;
}

function LegalDocument({ id }: { id: LegalDocId }) {
  const { key, hash } = useLocation();
  const navigate = useNavigate();
  const wide = useMediaQuery('(min-width: 1024px)');
  // Fixed on arrival: following a link from the contents changes the location key.
  const [cameFromApp] = useState(() => key !== 'default');
  const heading = useRef<HTMLHeadingElement>(null);
  const doc = LEGAL_DOCS[id];

  useEffect(() => {
    // Opened from another page of the app: start at the title and announce the new page.
    if (cameFromApp && !hash) heading.current?.focus();
    // The page is drawn after the browser has looked for the section named in the address.
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [cameFromApp, hash]);

  return (
    <div className="legal">
      <header className="legal-top">
        <Link to="/" className="legal-brand">
          <img src="/icons/icon.svg" width="32" height="32" alt="" />
          {t.app.name}
        </Link>
        {cameFromApp && (
          <button type="button" className="legal-back" onClick={() => navigate(-1)}>
            <Icon name="chevronLeft" />
            {t.legal.back}
          </button>
        )}
      </header>
      <div className="legal-body">
        {wide && (
          <aside className="legal-toc">
            <p className="legal-toc-title">{t.legal.contents}</p>
            <Contents doc={doc} />
          </aside>
        )}
        <main className="legal-main">
          <article className="legal-doc" aria-labelledby="legal-title">
            <h1 id="legal-title" ref={heading} tabIndex={-1}>
              {doc.title}
            </h1>
            <p className="legal-version">
              {t.legal.version(
                legalVersionLabel(id === 'confidentialitate' ? PRIVACY_NOTICE_VERSION : undefined),
              )}
            </p>
            {doc.intro.map((paragraph) => (
              <p key={paragraph} className="legal-intro">
                {paragraph}
              </p>
            ))}
            {!wide && (
              <details className="legal-toc">
                <summary>{t.legal.contents}</summary>
                <Contents doc={doc} />
              </details>
            )}
            {doc.sections.map((section, i) => (
              <Section key={section.id} section={section} number={i + 1} />
            ))}
            {doc.annexes?.map((annex) => (
              <Section key={annex.id} section={annex} />
            ))}
          </article>
        </main>
      </div>
      <footer className="legal-foot">
        <LegalLinks exclude={id} label={t.legal.others} />
        <p className="legal-help">
          {t.legal.questions} <ContactLinks />
        </p>
      </footer>
    </div>
  );
}

function Contents({ doc }: { doc: LegalDoc }) {
  return (
    <nav aria-label={t.legal.contents}>
      <ol>
        {doc.sections.map((section, i) => (
          <li key={section.id}>
            <a href={`#${section.id}`}>
              <span className="legal-num">{i + 1}.</span> <span>{section.title}</span>
            </a>
          </li>
        ))}
        {doc.annexes?.map((annex) => (
          <li key={annex.id}>
            <a href={`#${annex.id}`}>
              <span>{annex.title}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function Section({ section, number }: { section: LegalSection; number?: number }) {
  return (
    <section id={section.id} className="legal-section">
      <h2>
        {number !== undefined && <span className="legal-num">{number}.</span>} {section.title}
      </h2>
      {section.blocks.map((block) => (
        <Block key={blockKey(block)} block={block} />
      ))}
    </section>
  );
}

function Block({ block }: { block: LegalBlock }) {
  if (typeof block === 'string') return <p>{block}</p>;
  if ('list' in block)
    return (
      <ul>
        {block.list.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  return <h3>{block.sub}</h3>;
}

function blockKey(block: LegalBlock): string {
  if (typeof block === 'string') return block;
  return 'list' in block ? block.list.join('\n') : 'sub:' + block.sub;
}
