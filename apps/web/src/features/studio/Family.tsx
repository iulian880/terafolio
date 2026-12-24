import { useState } from 'react';
import { type ClientData, uuid7 } from '@terafolio/shared';
import { AutoGrowTextarea, Button, SelectField, TextField } from '../../ui';
import type { ClientProps } from './CaseStudio';
type Member = NonNullable<ClientData['family']>[number];
const relations = {
  bunici: 'Bunic(ă)',
  parinti: 'Părinte',
  frati: 'Frate / soră',
  partener: 'Partener(ă)',
  copii: 'Copil',
  altele: 'Altă persoană',
};
const symbols = { cerc: 'Cerc', patrat: 'Pătrat', romb: 'Romb' };
const bonds = {
  simpla: 'Neutră',
  apropiata: 'Apropiată',
  distanta: 'Distantă',
  tensionata: 'Tensionată',
};
const choices = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
const levels = { bunici: 0, parinti: 1, frati: 2, partener: 2, copii: 3, altele: 2 };
const center: Member = {
  code: '',
  id: '',
  relation: 'altele',
  symbol: 'romb',
  bond: 'simpla',
  note: '',
};
export function Family({ client, save }: ClientProps) {
  const family = client.data.family ?? [];
  const [draft, setDraft] = useState<Member>({ ...center, relation: 'parinti' });
  const [remove, setRemove] = useState(false);
  const editing = family.some((m) => m.id === draft.id);
  const conflict = family.some((m) => m.id !== draft.id && m.code === draft.code.trim());
  const reset = () => {
    setDraft({ ...center, relation: 'parinti' });
    setRemove(false);
  };
  const rows = [0, 1, 2, 3].map((l) => family.filter((m) => levels[m.relation] === l));
  const peers = rows[2] ?? [];
  peers.splice(Math.floor(peers.length / 2), 0, { ...center, code: client.data.code });
  const width = Math.max(300, ...rows.map((row) => row.length * 78));
  const points = rows
    .filter((row) => row.length)
    .flatMap((row, l) =>
      row.map((m, i) => ({ m, x: (width - (row.length - 1) * 78) / 2 + i * 78, y: 38 + l * 90 })),
    );
  const origin = points.find((p) => p.m.id === '') ?? { x: width / 2, y: 38 };
  function edit(m: Member) {
    setDraft(m);
    setRemove(false);
  }
  function commit() {
    if (!draft.code.trim() || conflict || (!editing && family.length >= 36)) return;
    const member = { ...draft, code: draft.code.trim(), id: draft.id || uuid7() };
    save({
      family: editing ? family.map((m) => (m.id === member.id ? member : m)) : [...family, member],
    });
    reset();
  }
  return (
    <div className="case-flow">
      <p>Adaugă persoane cu inițiale. Liniile arată legătura fiecăreia cu persoana din dosar.</p>
      <div className="family-map">
        <svg
          width={width}
          height={rows.filter((row) => row.length).length * 90}
          viewBox={'0 0 ' + width + ' ' + rows.filter((row) => row.length).length * 90}
          aria-label="Relațiile din familie"
          role="img"
        >
          {points
            .filter((p) => p.m.id)
            .map(({ m, x, y }) => (
              <path
                key={m.id}
                d={
                  origin.y === y
                    ? 'M' +
                      origin.x +
                      ' ' +
                      origin.y +
                      ' Q' +
                      (origin.x + x) / 2 +
                      ' ' +
                      (y - 64) +
                      ' ' +
                      x +
                      ' ' +
                      y
                    : 'M' + origin.x + ' ' + origin.y + ' L' + x + ' ' + y
                }
                stroke={m.bond === 'tensionata' ? 'var(--color-danger)' : 'currentColor'}
                strokeWidth={m.bond === 'apropiata' ? 4 : 1.5}
                strokeDasharray={m.bond === 'distanta' ? '5 4' : undefined}
                fill="none"
              />
            ))}
          {points.map(({ m, x, y }) => (
            <g
              key={m.id}
              transform={'translate(' + x + ' ' + y + ')'}
              onClick={() => {
                if (m.id) edit(m);
              }}
              data-active={!m.id || m.id === draft.id}
            >
              {m.symbol === 'cerc' ? (
                <circle r="23" />
              ) : m.symbol === 'patrat' ? (
                <rect x="-22" y="-22" width="44" height="44" rx="3" />
              ) : (
                <path d="M0 -28L31 0L0 28L-31 0Z" />
              )}
              <text y="4" textAnchor="middle">
                {m.code}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div className="family-list">
        {family.map((m) => (
          <button type="button" aria-pressed={draft.id === m.id} key={m.id} onClick={() => edit(m)}>
            {m.code} · {relations[m.relation]} · {bonds[m.bond]}
          </button>
        ))}
      </div>
      <h3>{editing ? 'Editează persoana' : 'Persoană nouă'}</h3>
      <div className="case-columns">
        <TextField
          label="Inițiale"
          maxLength={5}
          value={draft.code}
          onChange={(code) => edit({ ...draft, code: code.toUpperCase().slice(0, 5) })}
        />
        <SelectField
          label="Relație"
          options={choices(relations)}
          value={draft.relation}
          onChange={(relation) => edit({ ...draft, relation })}
        />
        <SelectField
          label="Simbol"
          options={choices(symbols)}
          value={draft.symbol}
          onChange={(symbol) => edit({ ...draft, symbol })}
        />
        <SelectField
          label="Legătură"
          options={choices(bonds)}
          value={draft.bond}
          onChange={(bond) => edit({ ...draft, bond })}
        />
      </div>
      <AutoGrowTextarea
        rows={2}
        label="Observație despre relație"
        maxLength={250}
        value={draft.note}
        onChange={(note) => edit({ ...draft, note })}
      />
      {conflict && <p role="alert">Aceste inițiale sunt deja folosite.</p>}
      <div className="case-actions">
        <Button
          variant="primary"
          isDisabled={conflict || !draft.code.trim() || (!editing && family.length >= 36)}
          onPress={commit}
        >
          {editing ? 'Actualizează' : 'Adaugă persoana'}
        </Button>
        {editing && (
          <>
            <Button onPress={reset}>Renunță</Button>
            <Button
              onPress={() => {
                if (!remove) {
                  setRemove(true);
                  return;
                }
                save({ family: family.filter((m) => m.id !== draft.id) });
                reset();
              }}
            >
              {remove ? 'Confirmă eliminarea' : 'Elimină'}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
