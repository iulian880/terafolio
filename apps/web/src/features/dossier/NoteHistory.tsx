import { useState } from 'react';
import { NOTE_HISTORY_LIMIT, type ClientData, type NoteSnapshot } from '@terafolio/shared';
import { snapshot } from '../../local/note-history';
import { Button, Icon, Sheet, toast } from '../../ui';

const sourceLabels: Record<NoteSnapshot['source'], string> = {
  auto: 'Înainte de editare',
  manual: 'Păstrată manual',
  restore: 'Înainte de restaurare',
};
const dateFormat = new Intl.DateTimeFormat('ro-RO', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

export function NoteHistory({
  data,
  save,
}: {
  data: ClientData;
  save: (patch: Partial<ClientData>) => void;
}) {
  const versions = data.noteHistory ?? [];
  const [selectedId, select] = useState<string>();
  const selected = versions.find((item) => item.id === selectedId);
  const current = versions[0]?.text === data.notes;
  function keep() {
    save({ noteHistory: snapshot(versions, data.notes, 'manual') });
    toast('Versiunea a fost păstrată în dosar.', { tone: 'success' });
  }
  function restore() {
    if (!selected || selected.text === data.notes) return;
    save({ notes: selected.text, noteHistory: snapshot(versions, data.notes, 'restore') });
    select(undefined);
    toast('Observațiile au fost restaurate.', { tone: 'success' });
  }

  return (
    <div className="folder-history">
      <Button size="sm" variant="ghost" onPress={keep} isDisabled={!data.notes.trim() || current}>
        <Icon name={current ? 'check' : 'bookmark'} />
        {current ? 'Versiune păstrată' : 'Păstrează versiunea'}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onPress={() => select(versions[0]?.id)}
        isDisabled={!versions.length}
      >
        <Icon name="history" /> Istoric ({versions.length})
      </Button>
      <Sheet
        isOpen={!!selected}
        onOpenChange={(open) => {
          if (!open) select(undefined);
        }}
        title="Istoricul observațiilor"
        footer={
          <>
            <Button variant="ghost" onPress={() => select(undefined)}>
              Închide
            </Button>
            <Button variant="primary" isDisabled={selected?.text === data.notes} onPress={restore}>
              Restaurează versiunea
            </Button>
          </>
        }
      >
        {selected && (
          <div className="folder-history-preview">
            <label>
              Versiunea din
              <select
                className="tf-input"
                value={selected.id}
                onChange={(e) => select(e.target.value)}
              >
                {versions.map((entry, index) => (
                  <option key={entry.id} value={entry.id}>
                    {index + 1}. {dateFormat.format(entry.savedAt)} · {sourceLabels[entry.source]}
                  </option>
                ))}
              </select>
            </label>
            <p className="folder-note-preview">{selected.text}</p>
            <p className="muted">
              {selected.text === data.notes
                ? 'Aceasta este versiunea curentă.'
                : 'La restaurare, observațiile curente vor fi păstrate în istoric dacă au conținut.'}{' '}
              Se păstrează până la {NOTE_HISTORY_LIMIT} versiuni, în funcție de lungime.
            </p>
          </div>
        )}
      </Sheet>
    </div>
  );
}
