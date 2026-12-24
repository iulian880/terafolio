import { useState } from 'react';
import { PROFILE_ID, uuid7 } from '@terafolio/shared';
import { Button, TextField, AutoGrowTextarea, toast } from '../../ui';
import { selectProfile, useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
import { shareOrDownloadPdf } from '../../lib/share-or-download';
import type { ClientProps } from './CaseStudio';
const starters = [
  {
    title: 'Jurnal de observație',
    body: 'Data și contextul\n\n\nCe s-a întâmplat?\n\n\nCe am observat la mine?\n\n\nCum am reacționat?\n\n\nCe aș vrea să discut la întâlnirea următoare?\n\n',
    id: 'journal',
  },
  {
    title: 'Între două ședințe',
    body: 'Ce mi-am propus să încerc?\n\n\nCe a funcționat?\n\n\nCe a fost dificil?\n\n\nCe aș schimba data viitoare?\n\n',
    id: 'between',
  },
  {
    title: 'Pași spre un obiectiv',
    body: 'Obiectivul meu\n\n\nPrimul pas\n\n\nCând îl pot face?\n\n\nDe ce sprijin am nevoie?\n\n\nCum recunosc progresul?\n\n',
    id: 'steps',
  },
];
type Material = (typeof starters)[number];
export function Materials({ client, save }: ClientProps) {
  const profile = useEntities(selectProfile);
  const custom = profile.materials ?? [];
  const { worksheetTitle: title = '', worksheet: body = '' } = client.data;
  const [replace, setReplace] = useState<Material>();
  const [saving, setSaving] = useState(false);
  const [remove, setRemove] = useState('');
  const [busy, setBusy] = useState(false);
  const [signature, setSignature] = useState(false);
  const author = [profile.practiceName, profile.therapistName].filter(Boolean).join(' · ');
  const filled = !!title.trim() && !!body.trim();
  function choose(m: Material) {
    setSaving(false);
    setRemove('');
    if ((title || body) && m !== replace) {
      setReplace(m);
      return;
    }
    save({ worksheetTitle: m.title, worksheet: m.body });
    setReplace(undefined);
  }
  async function generate() {
    if (!filled || busy) return;
    const epoch = vault.epoch;
    const active = () => vault.isUnlocked() && epoch === vault.epoch;
    setBusy(true);
    try {
      const { buildWorksheet } = await import('../../pdf/worksheet');
      if (!active()) return;
      const file = await buildWorksheet(title, body, signature ? author : '');
      if (active()) await shareOrDownloadPdf(file, 'Fisa-de-lucru.pdf', title, active);
    } catch {
      if (active()) toast('Nu am putut genera fișa.', { tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="case-flow">
      <div className="case-feature">
        <small>Biblioteca de materiale</small>
        <h3>Alege o fișă sau scrie de la zero.</h3>
      </div>
      <div className="family-list">
        {starters.map((m) => (
          <button type="button" onClick={() => choose(m)} key={m.id}>
            {m.title}
          </button>
        ))}
      </div>
      {custom.length > 0 && (
        <details>
          <summary>Șabloanele mele ({custom.length})</summary>
          {custom.map((m) => (
            <div key={m.id} className="case-actions">
              <Button onPress={() => choose(m)}>{m.title}</Button>
              <Button
                size="sm"
                onPress={() => {
                  if (remove !== m.id) {
                    setRemove(m.id);
                    return;
                  }
                  useEntities
                    .getState()
                    .put('profile', PROFILE_ID, { materials: custom.filter((v) => v.id !== m.id) });
                  setRemove('');
                }}
              >
                {remove === m.id ? 'Confirmă eliminarea' : 'Elimină'}
              </Button>
            </div>
          ))}
        </details>
      )}
      {replace && (
        <div className="case-actions">
          <p>Înlocuiești conținutul fișei curente cu „{replace.title}”?</p>
          <Button onPress={() => choose(replace)}>Înlocuiește</Button>
          <Button onPress={() => setReplace(undefined)}>Renunță</Button>
        </div>
      )}
      <TextField
        label="Titlul fișei"
        value={title}
        maxLength={90}
        onChange={(worksheetTitle) => {
          setSaving(false);
          save({ worksheetTitle });
        }}
      />
      <AutoGrowTextarea
        rows={5}
        label="Conținut"
        value={body}
        maxLength={16000}
        onChange={(worksheet) => {
          setSaving(false);
          save({ worksheet });
        }}
        description="Ciorna se salvează în acest dosar. PDF-ul va conține textul afișat."
      />
      {author && (
        <label className="case-check">
          <input
            type="checkbox"
            checked={signature}
            onChange={(e) => setSignature(e.target.checked)}
          />
          Include antetul cabinetului
        </label>
      )}
      <div className="case-actions">
        <Button variant="primary" isDisabled={!filled || busy} onPress={() => void generate()}>
          {busy ? 'Se pregătește…' : 'Descarcă fișa PDF'}
        </Button>
        <Button
          isDisabled={!filled || body.length > 8000 || custom.length >= 25}
          onPress={() => setSaving(true)}
        >
          Salvează ca șablon
        </Button>
      </div>
      {saving && (
        <div className="case-actions">
          <p>
            Șablonul va fi disponibil în toate dosarele tale. Verifică să nu conțină date personale.
          </p>
          <Button
            isDisabled={!filled || body.length > 8000 || custom.length >= 25}
            onPress={() => {
              useEntities.getState().put('profile', PROFILE_ID, {
                materials: [...custom, { id: uuid7(), title: title.trim(), body }],
              });
              setSaving(false);
              toast('Șablonul a fost salvat.', { tone: 'success' });
            }}
          >
            Confirmă salvarea
          </Button>
          <Button onPress={() => setSaving(false)}>Renunță</Button>
        </div>
      )}
      {(body.length > 8000 || custom.length >= 25) && (
        <p>Poți păstra până la 25 de șabloane, fiecare de cel mult 8.000 de caractere.</p>
      )}
    </div>
  );
}
