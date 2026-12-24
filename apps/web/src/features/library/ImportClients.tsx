import { useRef, useState } from 'react';
import { uuid7 } from '@terafolio/shared';
import { downloadBlob } from '../../lib/download';
import { selectClients, selectProfile, useEntities } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { saveQueue, useSaveStatus } from '../../local/save-queue';
import { vault } from '../../local/vault';
import { useNamesHidden } from '../../shell/discretion';
import { t } from '../../text/ro';
import { Banner, Button, Icon, Sheet, toast } from '../../ui';
import { importColumns, ImportError, previewRows, readClientSheet } from './import-clients';
import './import-clients.css';

function template() {
  const csv =
    '\ufeff' + importColumns.join(';') + '\r\nAM;Ana M.;Activ;31;2026-03-15;200;Săptămânal;;\r\n';
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'Model-dosare.csv');
}

type Preview = ReturnType<typeof previewRows>;

export function ImportClients({ close, done }: { close: () => void; done: () => void }) {
  const hidden = useNamesHidden();
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState<'reading' | 'saving'>();
  const input = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const [epoch] = useState(() => vault.epoch);
  const ready = () => vault.isUnlocked() && vault.epoch === epoch;
  const issues = preview?.items.filter((entry) => entry.issue).length ?? 0;
  async function read(file: File) {
    setPending('reading');
    setError('');
    setPreview(undefined);
    try {
      const { rows, excel, date1904 } = await readClientSheet(file);
      if (!ready()) return;
      const state = useEntities.getState();
      setPreview(
        previewRows(
          rows,
          selectClients(state).map(({ data }) => data.code),
          todayIsoDate(),
          selectProfile(state).defaultFee,
          excel,
          date1904,
        ),
      );
    } catch (e) {
      setError(
        e instanceof ImportError
          ? e.message
          : 'Fișierul nu poate fi citit. Încearcă un fișier Excel fără parolă sau un CSV salvat în UTF-8.',
      );
    } finally {
      setPending(undefined);
    }
  }

  async function confirmImport() {
    if (!preview || pending || saving.current || issues || !ready()) return;
    const state = useEntities.getState();
    const existing = selectClients(state);
    // Recheck the whole batch against changes received since opening the preview.
    const codes = new Set(existing.map(({ data }) => data.code.trim().toUpperCase()));
    const drafts = preview.items.flatMap(({ draft }) => (draft ? [draft] : []));
    if (drafts.length !== preview.items.length || drafts.some(({ code }) => codes.has(code))) {
      setError('Biblioteca s-a schimbat. Alege fișierul din nou pentru verificarea codurilor.');
      setPreview(undefined);
      return;
    }
    saving.current = true;
    setPending('saving');
    try {
      // As for individual offline creation, the sync engine reserves official numbers later.
      let number = existing.reduce((max, item) => Math.max(max, item.data.number), 0);
      for (const draft of drafts) {
        state.create('client', uuid7(), { ...draft, number: ++number, numberProvisional: true });
      }
      await saveQueue.flush();
      if (!ready()) return;
      if (useSaveStatus.getState().state === 'error') {
        setError(
          'Salvarea locală nu este completă. Verifică spațiul disponibil înainte să închizi aplicația.',
        );
        setPreview(undefined);
        return;
      }
      toast(drafts.length === 1 ? 'Un dosar importat.' : 'Dosare importate · ' + drafts.length, {
        tone: 'success',
      });
      done();
    } catch {
      setError('Importul s-a oprit. Verifică dosarele din bibliotecă înainte să încerci din nou.');
      setPreview(undefined);
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  }

  return (
    <Sheet
      isOpen
      title="Importă dosare"
      isDismissable={pending !== 'saving'}
      onOpenChange={(open) => {
        if (!open && !saving.current) close();
      }}
      footer={
        <>
          <Button isDisabled={pending === 'saving'} onPress={close}>
            Anulează
          </Button>
          <Button
            variant="primary"
            loading={pending === 'saving'}
            isDisabled={!preview || !!issues || !!pending}
            onPress={() => void confirmImport()}
          >
            Confirmă importul
          </Button>
        </>
      }
    >
      <div className="tf-import">
        <p>
          Prima linie trebuie să conțină coloana <strong>Cod</strong>. Restul câmpurilor sunt
          opționale. Fișierul se citește pe dispozitiv. Doar dosarele confirmate se salvează și se
          sincronizează criptat.
        </p>
        <div className="tf-import-source">
          <input
            ref={input}
            hidden
            type="file"
            accept=".csv,.xlsx"
            aria-label="Fișier de import"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void read(file);
            }}
          />
          <Button
            isDisabled={!!pending}
            loading={pending === 'reading'}
            onPress={() => input.current?.click()}
          >
            <Icon name="upload" />
            {preview ? 'Schimbă fișierul' : 'Alege fișierul'}
          </Button>
          <Button variant="ghost" onPress={template}>
            <Icon name="download" />
            Model CSV
          </Button>
          <p className="muted">
            Excel .xlsx (prima foaie, rândurile vizibile) sau CSV UTF-8 · max. 2 MB și 250 de
            dosare.
          </p>
        </div>
        {error && <Banner tone="danger">{error}</Banner>}
        {preview && (
          <>
            {preview.ignored.length > 0 && (
              <Banner tone="warning">
                Coloane nerecunoscute, excluse din import · {preview.ignored.length}. Compară
                antetul cu modelul CSV.
              </Banner>
            )}
            {issues ? (
              <Banner tone="danger">
                Rânduri cu probleme · {issues}. Corectează fișierul și alege-l din nou. Nu s-a
                importat nimic.
              </Banner>
            ) : (
              <p role="status">
                <strong>Dosare de importat · {preview.items.length}</strong>
              </p>
            )}
            <ol className="tf-import-rows" aria-label="Previzualizare dosare">
              {preview.items.map(({ row, code, name, draft, issue }, index) => (
                <li key={index}>
                  <span className="muted">Rând {row}</span>
                  <div>
                    <strong>
                      {code.slice(0, 12) || '—'}
                      {!hidden && name && ' · ' + name.slice(0, 100)}
                    </strong>
                    {draft && (
                      <p className="muted">
                        {t.library.status[draft.status]} · {draft.startDate} · {draft.fee} RON ·{' '}
                        {t.library.frequency[draft.frequency]}
                        {draft.age && ' · ' + draft.age + ' ani'}
                      </p>
                    )}
                    {issue && <p className="tf-import-error">{issue}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </Sheet>
  );
}
