import { useState } from 'react';
import { type Experiments, FEEDBACK_TOPICS } from '@terafolio/shared';
import { ApiError } from '../../api/client';
import { Button } from '../../ui';
import { Form, FormError, useAction } from '../forms';
import { setExperiments } from '../settings/account-api';
import { cohorts, navigationInsights } from './business';
import { features, type Metrics, type Row } from './metrics';
import { percent } from './Usage';

const number = new Intl.NumberFormat('ro-RO').format;
export function Cohorts({ rows, today }: { rows: Row[]; today: string }) {
  const [limit, setLimit] = useState(6);
  const { groups, monthly } = cohorts(rows, today);
  const date = new Intl.DateTimeFormat('ro-RO', {
    timeZone: 'UTC',
    month: monthly ? 'short' : '2-digit',
    year: monthly ? 'numeric' : '2-digit',
    day: monthly ? undefined : '2-digit',
  });
  return (
    <section className="stats-group stats-cohorts">
      <h2>Retenție pe cohorte</h2>
      <p>
        Conturi grupate după {monthly ? 'luna' : 'săptămâna'} primei utilizări observate în perioada
        aleasă. Fiecare coloană include doar conturile pentru care ziua respectivă s-a încheiat.
      </p>
      {!groups.length ? (
        <p className="stats-empty">Încă nu avem prime utilizări în acest interval.</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th scope="col">{monthly ? 'Luna' : 'Din data'}</th>
                <th scope="col">Ziua 1</th>
                <th scope="col">Ziua 7</th>
                <th scope="col">Ziua 30</th>
              </tr>
            </thead>
            <tbody>
              {groups.slice(0, limit).map((group) => (
                <tr key={group.day}>
                  <th scope="row">
                    {date.format(new Date(group.day))}
                    <small>
                      {number(group.total)} {group.total === 1 ? 'cont' : 'conturi'}
                    </small>
                  </th>
                  {group.returns.map(({ day, returned, eligible }) => (
                    <td
                      key={day}
                      data-intensity={eligible ? Math.ceil((returned / eligible) * 4) : undefined}
                    >
                      {eligible ? (
                        <>
                          {percent(returned, eligible)}
                          <small>
                            {number(returned)} / {number(eligible)}
                          </small>
                        </>
                      ) : (
                        <span aria-label="În curs">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {groups.length > limit && (
            <Button onPress={() => setLimit((n) => n + 6)}>Mai multe cohorte</Button>
          )}
        </>
      )}
    </section>
  );
}

export function Adoption({ flows }: { flows: Metrics }) {
  const { total, mentions } = navigationInsights(flows);
  return (
    <section className="stats-group">
      <h2>Funcții folosite în navigare</h2>
      <p>
        Procent din cele {number(total)} secvențe care includ aplicația. Numărăm fiecare funcție o
        singură dată pe secvență. O persoană poate genera mai multe secvențe.
      </p>
      {!total ? (
        <p className="stats-empty">Nu există secvențe pentru selecția curentă.</p>
      ) : (
        <dl>
          {Object.entries(features)
            .sort(([a], [b]) => (mentions[b] ?? 0) - (mentions[a] ?? 0))
            .map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{percent(mentions[key] ?? 0, total)}</dd>
                <progress aria-label={label} max={total} value={mentions[key] ?? 0} />
              </div>
            ))}
        </dl>
      )}
    </section>
  );
}

export function Steps({ flows }: { flows: Metrics }) {
  const { steps } = navigationInsights(flows);
  return (
    <section className="stats-group stats-steps">
      <h2>Între pași</h2>
      <p>
        Procentul trecerilor directe la pasul indicat. Excludem secvențele încheiate fără un pas
        următor cunoscut.
      </p>
      <dl>
        {steps.map(({ label, next, other, end }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{percent(next, next + other)}</dd>
            {next + other > 0 && <progress aria-label={label} max={next + other} value={next} />}
            <dd>
              <small>
                {number(next)} direct · {number(other)} spre alt ecran · {number(end)} necunoscute
              </small>
            </dd>
          </div>
        ))}
      </dl>
      <p>
        Schimbarea direcției poate fi intenționată. Încheierea unei secvențe nu confirmă abandonul.
      </p>
    </section>
  );
}

export const voteLabels = Object.fromEntries(
  Object.entries(FEEDBACK_TOPICS).map(([key, label]) => ['vote_' + key, label]),
);

export function ExperimentsPanel({
  initial,
  onSave,
}: {
  initial: Experiments;
  onSave: (flags: Experiments) => void;
}) {
  const [percent, setPercent] = useState(initial.feedbackPercent);
  const [line, setLine] = useState(initial.lineChart);
  const [saved, setSaved] = useState(false);
  const action = useAction();
  const dirty = line !== initial.lineChart || percent !== initial.feedbackPercent;
  async function submit() {
    try {
      const result = await setExperiments({
        revision: initial.revision,
        feedbackPercent: percent,
        lineChart: line,
      });
      onSave(result);
      setSaved(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        throw new FormError(
          'Opțiunile au fost modificate pe alt dispozitiv. Actualizează statisticile și încearcă din nou.',
        );
      throw error;
    }
  }
  return (
    <section className="stats-group stats-experiments">
      <h2>Experimente</h2>
      <Form action={action} submit={submit} label="Salvează opțiunile" disabled={!dirty}>
        <label>
          <span>
            Voturi în Profil <strong>{percent}%</strong>
          </span>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={percent}
            aria-valuetext={percent + '% din conturi'}
            disabled={action.busy}
            onChange={(event) => setPercent(event.target.valueAsNumber)}
          />
        </label>
        <small>
          {percent === 0
            ? 'Votul este oprit.'
            : percent === 100
              ? 'Toate conturile eligibile pot vota.'
              : 'Selecția este stabilă pe toate dispozitivele. Proporția reală poate varia.'}{' '}
          Schimbarea apare la următoarea deschidere a profilului.
        </small>
        <label className="stats-flag">
          <input
            type="checkbox"
            checked={line}
            disabled={action.busy}
            onChange={(e) => setLine(e.target.checked)}
          />
          Grafic cu linie în loc de bare
        </label>
        <small>
          Doar în panoul de administrare. O singură valoare rămâne reprezentată printr-o bară.
        </small>
      </Form>
      {saved && !dirty && <p role="status">Opțiunile au fost salvate.</p>}
    </section>
  );
}
