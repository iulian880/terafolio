import { useState } from 'react';
import { screens, validFlow, type ScreenCode } from '@terafolio/shared';
import { Button, Icon } from '../../ui';
import { downloadBlob } from '../../lib/download';
import type { Metrics } from './metrics';

export function Paths({ values, length }: { values: Metrics; length: number }) {
  const [filter, setFilter] = useState('');
  const [limit, setLimit] = useState(12);
  const groups = Object.entries(values)
    .filter(([key]) => validFlow(key) && key.slice(5).includes(filter))
    .sort(([, a], [, b]) => b - a)
    .map(([key, n]) => ({
      key,
      n,
      names: [...key.slice(5)].map((code) => screens[code as ScreenCode]),
    }));
  const total = groups.reduce((s, g) => s + g.n, 0);
  function download() {
    const data = ['Traseu;Apariții', ...groups.map((g) => g.names.join(' → ') + ';' + g.n)].join(
      '\r\n',
    );
    downloadBlob(
      new Blob(['\uFEFF', data], { type: 'text/csv;charset=utf-8' }),
      'Trasee-Terafolio-' + (length ? length + '-zile' : 'toata-perioada') + '.csv',
    );
  }
  return (
    <section className="stats-group stats-paths">
      <h2>Ordinea ecranelor</h2>
      <p>
        {length ? 'Ultimele ' + length + ' zile' : 'Toată perioada'} ·{' '}
        {total.toLocaleString('ro-RO')} secvențe. Fiecare rând reunește pași identici. O vizită
        poate genera mai multe secvențe, de maximum șase ecrane. Nu legăm secvențele între ele.
      </p>
      <div className="stats-title">
        <select
          className="tf-select"
          aria-label="Trasee care includ ecranul"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setLimit(12);
          }}
        >
          <option value="">Toate ecranele</option>
          {Object.entries(screens).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        <Button onPress={download} isDisabled={!total}>
          <Icon name="download" /> CSV trasee
        </Button>
      </div>
      {!total && <p>Nu există trasee pentru selecția curentă.</p>}
      <ol>
        {groups.slice(0, limit).map(({ key, n, names }) => (
          <li key={key}>
            <div>
              {names.map((name, i) => (
                <span key={i}>
                  {i > 0 && <span aria-hidden="true"> → </span>}
                  {name}
                </span>
              ))}
            </div>
            <strong>{n.toLocaleString('ro-RO')}×</strong>
          </li>
        ))}
      </ol>
      {groups.length > limit && (
        <Button onPress={() => setLimit(limit + 12)}>Mai multe trasee</Button>
      )}
    </section>
  );
}
