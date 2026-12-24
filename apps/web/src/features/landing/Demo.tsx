import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../ui';
import { t } from '../../text/ro';

// Synthetic data only. This component deliberately has no account, sync or storage dependency.
const examples = [
  {
    code: 'AM',
    name: 'Ana M.',
    time: '09:00',
    session: 8,
    note: 'Observă mai ușor momentele în care are nevoie de o pauză.',
  },
  {
    code: 'DL',
    name: 'Dan L.',
    time: '11:30',
    session: 3,
    note: 'A revenit la plimbările de dimineață.',
  },
  {
    code: 'ES',
    name: 'Eva S.',
    time: '15:00',
    session: 5,
    note: 'A reușit să păstreze un program de somn mai regulat.',
  },
] as const;
const views = [
  ['library', 'Dosare'],
  ['fileText', 'Protocol'],
  ['calendar', 'Agendă'],
] as const;
type View = (typeof views)[number][0];

export function Demo() {
  const [view, setView] = useState<View>('library');
  const [person, setPerson] = useState<(typeof examples)[number]>(examples[0]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({});
  const protocolHeading = useRef<HTMLHeadingElement>(null);
  const focusOnOpen = useRef(false);
  useLayoutEffect(() => {
    if (view === 'fileText' && focusOnOpen.current) {
      focusOnOpen.current = false;
      protocolHeading.current?.focus({ preventScroll: true });
    }
  }, [view]);
  return (
    <section className="lp-demo" aria-label="Cabinet demonstrativ">
      <div className="lp-demo-bar">
        <div role="group" aria-label="Ecrane demo">
          {views.map(([key, title]) => (
            <button
              type="button"
              key={key}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              <Icon name={key} />
              {title}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="lp-demo-reset"
          onClick={() => {
            setNotes({});
            setConfirmed({});
            setPerson(examples[0]);
            setView('library');
          }}
        >
          <Icon name="refresh" /> Reia demo
        </button>
      </div>
      <div className="lp-demo-pane" key={view}>
        {view === 'library' ? (
          <>
            <h2>Bibliotecă</h2>
            <p>Alege un dosar pentru a deschide protocolul de ședință.</p>
            <div className="lp-samples">
              {examples.map((client) => (
                <button
                  key={client.code}
                  type="button"
                  onClick={() => {
                    focusOnOpen.current = true;
                    setPerson(client);
                    setView('fileText');
                  }}
                >
                  <strong>{client.code}</strong>
                  {client.name}
                  <small>Ședința {client.session}</small>
                </button>
              ))}
            </div>
          </>
        ) : view === 'fileText' ? (
          <>
            <h2 ref={protocolHeading} tabIndex={-1}>
              Protocol ACCPI · {person.name}
            </h2>
            <p>Ședința {person.session} · 50 min</p>
            <div className="lp-demo-notes">
              {Object.values(t.protocol.questions).map((question, index) => {
                const key = person.code + index;
                return (
                  <label key={key} className={'lp-q lp-q' + (index + 1)}>
                    {question}
                    <textarea
                      autoComplete="off"
                      spellCheck={false}
                      rows={2}
                      placeholder="Scrie un exemplu…"
                      value={notes[key] ?? (index === 0 ? person.note : '')}
                      onChange={(event) => setNotes({ ...notes, [key]: event.target.value })}
                    />
                  </label>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <h2>Agenda zilei</h2>
            <p aria-live="polite">
              {examples.filter(({ code }) => confirmed[code]).length} din 3 programări confirmate
            </p>
            {examples.map(({ code, time, name }) => (
              <div key={code} className="lp-demo-event">
                <time>{time}</time>
                <strong>{name}</strong>
                <button
                  type="button"
                  className="tf-btn"
                  aria-pressed={!!confirmed[code]}
                  aria-label={'Confirmă programarea pentru ' + name}
                  onClick={() => setConfirmed({ ...confirmed, [code]: !confirmed[code] })}
                >
                  {confirmed[code] ? (
                    <>
                      <Icon name="check" /> Confirmată
                    </>
                  ) : (
                    'Confirmă'
                  )}
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
