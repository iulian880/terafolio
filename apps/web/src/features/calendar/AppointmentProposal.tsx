import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { downloadBlob } from '../../lib/download';
import { fmtCount, fmtDate, t } from '../../text/ro';
import { Button, Icon } from '../../ui';
import { CopyAction } from './CopyAction';
import { formatRomanianDayHeading } from './calendar-utils';
import { proposedTimeIcs, readProposal } from './proposal';
import './proposal.css';

export function AppointmentProposal() {
  const { hash } = useLocation();
  const [now, setNow] = useState(() => new Date());
  const [choice, choose] = useState('');
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = window.setInterval(update, 30000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const options = readProposal(hash, now);
  const selected = options?.slots.find((slot) => slot.value === choice);
  const reply = selected
    ? 'Bună ziua! Mi se potrivește data de ' +
      fmtDate(selected.date) +
      ', la ora ' +
      selected.time +
      '. Aștept confirmarea.'
    : '';
  return (
    <main className="tf-proposal">
      <title>{'Propunere de programare · ' + t.app.name}</title>
      <section>
        <header>
          <img src="/icons/icon.svg" width="32" height="32" alt="" />
          {t.app.name}
          <svg aria-hidden="true" viewBox="0 0 170 92" fill="none">
            <circle cx="108" cy="45" r="21" fill="currentColor" opacity=".6" />
            {Array.from({ length: 10 }, (_, i) => (
              <path
                key={i}
                d={`M-12 ${83 + i * 4} Q45 ${25 + i * 6} 96 ${62 + i * 4} T190 ${36 + i * 5}`}
                stroke="currentColor"
                opacity=".7"
              />
            ))}
          </svg>
        </header>
        <div className="tf-proposal-content">
          {!options?.slots.length ? (
            <>
              <h1>{options ? 'Intervalele au trecut' : 'Link incomplet sau invalid'}</h1>
              <p>Solicită un nou link persoanei care ți-a propus programarea.</p>
            </>
          ) : (
            <>
              <h1>Alege ora potrivită</h1>
              <p>{fmtCount(options.duration, 'minut', 'minute')} · Ora României</p>
              <fieldset>
                <legend className="sr-only">Intervalele propuse</legend>
                {options.slots.map((slot) => (
                  <label key={slot.value}>
                    <input
                      type="radio"
                      name="interval"
                      checked={choice === slot.value}
                      onChange={() => choose(slot.value)}
                    />
                    <span>
                      {formatRomanianDayHeading(slot.date)} {slot.date.slice(0, 4)}
                    </span>
                    <strong>
                      {slot.time}–{slot.endTime}
                      {slot.date !== slot.endDate && ' (+1 zi)'}
                    </strong>
                  </label>
                ))}
              </fieldset>
              <p>
                Trimite răspunsul în conversația în care ai primit linkul. Programarea devine
                valabilă după confirmare.
              </p>
              {selected && (
                <div className="tf-proposal-reply">
                  <p aria-live="polite">{reply}</p>
                  <div className="tf-proposal-actions">
                    <CopyAction label="Copiază răspunsul" text={reply} />
                    <Button
                      variant="secondary"
                      onPress={() => {
                        const blob = new Blob([proposedTimeIcs(selected)], {
                          type: 'text/calendar;charset=utf-8',
                        });
                        downloadBlob(blob, 'interval-propus.ics');
                      }}
                    >
                      <Icon name="calendar" className="tf-icon-sm" />
                      Păstrează în calendar
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
