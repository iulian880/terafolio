import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { PUBLIC_PAGES, type ResourceId } from '@terafolio/shared';
import { Icon } from '../../ui';
import { DemoLink, PublicFooter, PublicHeader } from './PublicChrome';
import { Demo } from './Demo';
import { GuideList } from './GuideList';
import { ServiceStatus } from './ServiceStatus';
import { guides, resources } from './guides';
import { siteAction, useSiteView } from './site-events';

const pages = { ...resources, ...guides };

function Help() {
  const [query, setQuery] = useState('');
  return (
    <>
      <label className="lp-search">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Caută în ghiduri și întrebări"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Caută un subiect…"
        />
      </label>
      <GuideList query={query} />
    </>
  );
}

function Updates() {
  return (
    <div className="lp-news">
      <section>
        <h2>Răspunsurile pacienților, în Astăzi</h2>
        <p>
          Când un pacient confirmă ședința, cere altă dată sau îți trimite o fișă ori un mesaj prin
          portal, răspunsul te așteaptă pe primul ecran. Un punct în meniu ți-l amintește până îl
          citești.
        </p>
      </section>
      <section>
        <h2>Chitanțe pentru plățile cash</h2>
        <p>
          În Rapoarte, la Încasări, emiți chitanța direct din ședință: număr automat, suma în litere
          și două exemplare pe o foaie, gata de semnat. Lista lor se exportă pentru contabil.
        </p>
      </section>
      <section>
        <h2>Programări cerute din portal</h2>
        <p>
          Alegi din calendar câteva ore libere, iar pacientul cere una. Tu hotărăști: o adaugi cu o
          apăsare sau îi propui altceva. Nimic nu se programează singur.
        </p>
      </section>
      <section>
        <h2>Cinci chestionare, completate acasă</h2>
        <p>
          Alege prin portal ce se potrivește cazului: PHQ-9, GAD-7, WHO-5, CORE-10 sau YP-CORE
          pentru adolescenți. Pacientul îl completează pe telefonul lui, iar tu vezi scorul și îl
          adaugi în dosar cu o apăsare.
        </p>
        <Link className="lp-link" to={PUBLIC_PAGES.scales}>
          Vezi cum trimiți un chestionar
        </Link>
      </section>
      <section>
        <h2>Mementouri pentru mâine</h2>
        <p>
          Clienții de mâine apar în Astăzi, fiecare cu mesajul deja scris pentru WhatsApp. Tu alegi
          destinatarul și confirmi trimiterea.
        </p>
        <Link className="lp-link" to={PUBLIC_PAGES.calendar}>
          Vezi cum trimiți un memento
        </Link>
      </section>
      <section>
        <h2>Căutare în tot ce ai scris</h2>
        <p>
          Căutarea rapidă găsește cuvinte din protocoale, notițe și planuri, cu sau fără diacritice,
          și te duce direct la pasaj.
        </p>
      </section>
      <section>
        <h2>Acord terapeutic și informare GDPR</h2>
        <p>
          Se completează din dosar, se descarcă în PDF și îți amintim de ele până sunt semnate.
          Textul este un model: îl adaptezi în Setări și îl verifici cu un jurist.
        </p>
      </section>
      <section>
        <h2>Un cabinet de probă, fără cont</h2>
        <p>
          În demo poți trece de la un dosar fictiv la protocolul ACCPI și poți confirma întâlnirile
          din agendă. Alege „Reia demo” pentru a reveni la exemplele inițiale.
        </p>
        <Link className="lp-link" to={PUBLIC_PAGES.demo}>
          Deschide cabinetul demonstrativ
        </Link>
      </section>
      <section>
        <h2>Ajutor pentru fiecare etapă</h2>
        <p>
          Poți căuta direct în ghiduri și în întrebările frecvente, chiar și fără diacritice. Am
          adăugat pașii pentru plăți, scale clinice și rezumatul de supervizare.
        </p>
        <Link className="lp-link" to={PUBLIC_PAGES.help}>
          Caută în ghiduri
        </Link>
      </section>
      <section>
        <h2>Verificarea conexiunii</h2>
        <p>
          Poți verifica de pe telefon sau calculator dacă serverul răspunde și când a avut loc
          ultima verificare.
        </p>
        <Link className="lp-link" to={PUBLIC_PAGES.status}>
          Verifică starea serviciului
        </Link>
      </section>
    </div>
  );
}

export function GuideScreen({ id }: { id: ResourceId }) {
  const page = pages[id];
  useSiteView();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [id]);
  return (
    <div className="lp">
      <PublicHeader current={id} />
      <main className={id === 'help' ? 'lp-guide lp-guide-wide' : 'lp-guide'}>
        {'sections' in page ? (
          <Link className="lp-kicker lp-back" to={PUBLIC_PAGES.help}>
            <Icon name="chevronLeft" /> Ghiduri pentru cabinet
          </Link>
        ) : (
          <p className="lp-kicker">
            {id === 'demo' ? 'Demo interactiv' : id === 'help' ? 'Centrul de ajutor' : 'Terafolio'}
          </p>
        )}
        <h1 tabIndex={-1} ref={title}>
          {page.title}
        </h1>
        {id !== 'help' && <p className="lp-lead">{page.description}</p>}
        {id === 'demo' && <Demo />}
        {id === 'help' && <Help />}
        {id === 'updates' && <Updates />}
        {id === 'status' && <ServiceStatus />}
        {'sections' in page &&
          page.sections.map(([heading, body], i) => (
            <section key={heading}>
              <h2>
                <span>{String(i + 1).padStart(2, '0')}</span>
                {heading}
              </h2>
              <p>{body}</p>
            </section>
          ))}
        <div className="lp-actions">
          {id !== 'demo' && id !== 'updates' && id !== 'status' && <DemoLink />}
          {id !== 'status' && (
            <Link
              to="/inregistrare"
              className="tf-btn tf-btn-primary tf-btn-lg lp-cta"
              onClick={() => siteAction('start_guide')}
            >
              Creează cont gratuit
            </Link>
          )}
          <Link to={PUBLIC_PAGES.home} className="lp-link">
            Descoperă Terafolio
          </Link>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
