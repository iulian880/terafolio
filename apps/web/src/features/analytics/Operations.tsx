import { useState } from 'react';
import type { SiteReport } from '@terafolio/shared';
import { deviceLabels, estimateMonthlyCost, incidents, releases } from './business';
import type { Row } from './metrics';
import { percent } from './Usage';

const number = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 }).format;
const date = new Intl.DateTimeFormat('ro-RO', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
}).format;
function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return number(bytes / 1024 ** 3) + ' GiB';
  if (bytes >= 1024 ** 2) return number(bytes / 1024 ** 2) + ' MiB';
  if (bytes >= 1024) return number(bytes / 1024) + ' KiB';
  return number(bytes) + ' B';
}
export function Storage({ data }: { data: NonNullable<SiteReport['storage']> }) {
  const [price, setPrice] = useState('');
  const estimate = estimateMonthlyCost(data.database, price);
  return (
    <section className="stats-group stats-capacity">
      <h2>Stocare și cost estimat</h2>
      <p>Dimensiuni la actualizarea raportului.</p>
      <dl>
        <div>
          <dt>Date criptate ale conturilor active</dt>
          <dd>{formatBytes(data.used)}</dd>
        </div>
        <div>
          <dt>Întreaga bază de date</dt>
          <dd>{formatBytes(data.database)}</dd>
        </div>
        <div>
          <dt>Limită la încărcare pe cont</dt>
          <dd>{formatBytes(data.quota)}</dd>
        </div>
        <div>
          <dt>Conturi la cel puțin 80% din limită</dt>
          <dd>{number(data.nearQuota)}</dd>
        </div>
      </dl>
      <label>
        Tarif de stocare în RON / GiB / lună
        <input
          className="tf-input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          maxLength={14}
          placeholder="Introdu tariful furnizorului"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
        />
      </label>
      <output>
        {estimate != null
          ? (estimate > 0 && estimate < 0.01 ? '< 0,01' : number(estimate)) + ' RON / lună'
          : price
            ? 'Introdu un tarif pozitiv sau zero.'
            : '—'}
      </output>
      <p>
        Simulare locală pentru întreaga bază, la volum constant. Exclude copiile de siguranță,
        traficul și costul serverului.
      </p>
    </section>
  );
}

export function ReleasePanel({ rows, version }: { rows: Row[]; version: string | undefined }) {
  const [selected, setSelected] = useState('');
  const versions = releases(rows);
  const item = versions.find((row) => row.version === selected) ?? versions[0];
  return (
    <>
      <section className="stats-group stats-versions">
        <div className="stats-title">
          <h2>Versiuni observate</h2>
          {item && (
            <select
              className="tf-input"
              aria-label="Versiune analizată"
              value={item.version}
              onChange={(event) => setSelected(event.target.value)}
            >
              {versions.map((r) => (
                <option key={r.version} value={r.version}>
                  {r.version}
                </option>
              ))}
            </select>
          )}
        </div>
        {version && (
          <p>
            Versiunea actuală a serverului · <strong>{version}</strong>
          </p>
        )}
        {!item ? (
          <p className="stats-empty">Încă nu avem date despre versiuni în această perioadă.</p>
        ) : (
          <>
            <p>
              Activitate observată în perioada aleasă · {date(new Date(item.first))}
              {item.last !== item.first ? ' – ' + date(new Date(item.last)) : ''}
            </p>
            <dl>
              <div>
                <dt>Porniri ale aplicației</dt>
                <dd>{number(item.counts.boot)}</dd>
              </div>
              <div>
                <dt>Erori în aplicație</dt>
                <dd>{number(incidents(item.counts))}</dd>
              </div>
              <div>
                <dt>Cereri către server</dt>
                <dd>{number(item.counts.request)}</dd>
              </div>
              <div>
                <dt>Erori server</dt>
                <dd>
                  {number(item.counts.error)}{' '}
                  <small>· {percent(item.counts.error, item.counts.request)}</small>
                </dd>
              </div>
            </dl>
            <p>
              Aplicația instalată poate rula o versiune anterioară. Grupăm cererile după versiunea
              serverului și erorile locale după versiunea aplicației.
            </p>
          </>
        )}
      </section>
      {item && (
        <>
          <section className="stats-group">
            <h2>Erori în aplicație</h2>
            <p>Maximum trei semnale din fiecare categorie la o pornire, când există conexiune.</p>
            <dl>
              <div>
                <dt>Afișarea ecranului</dt>
                <dd>{number(item.counts.render)}</dd>
              </div>
              <div>
                <dt>Încărcarea resurselor</dt>
                <dd>{number(item.counts.resource)}</dd>
              </div>
              <div>
                <dt>Execuție</dt>
                <dd>{number(item.counts.runtime)}</dd>
              </div>
              <div>
                <dt>Operațiuni asincrone</dt>
                <dd>{number(item.counts.promise)}</dd>
              </div>
            </dl>
          </section>
          <section className="stats-group stats-devices">
            <h2>Dispozitive · {item.version}</h2>
            <p>
              Categoriile sunt estimate din informațiile declarate de browser. O pornire poate
              genera mai multe erori.
            </p>
            <div>
              {(Object.keys(deviceLabels) as Array<keyof typeof deviceLabels>).map((key) => {
                const counts = item.devices[key];
                return (
                  <section key={key}>
                    <h3>{deviceLabels[key]}</h3>
                    <dl>
                      <div>
                        <dt>Porniri</dt>
                        <dd>{number(counts.boot)}</dd>
                      </div>
                      <div>
                        <dt>Erori aplicație</dt>
                        <dd>{number(incidents(counts))}</dd>
                      </div>
                      <div>
                        <dt>Cereri API</dt>
                        <dd>{number(counts.request)}</dd>
                      </div>
                      <div>
                        <dt>Erori 5xx</dt>
                        <dd>{number(counts.error)}</dd>
                      </div>
                    </dl>
                  </section>
                );
              })}
            </div>
          </section>
        </>
      )}
    </>
  );
}
