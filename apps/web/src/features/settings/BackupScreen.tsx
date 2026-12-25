import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { PROFILE_ID } from '@terafolio/shared';
import { useEntities } from '../../local/entities';
import { downloadBlob } from '../../lib/download';
import {
  DocumentUnavailableError,
  backupFilename,
  exportBackup,
  getLastBackupAt,
  importBackup,
  markBackupSaved,
  readBackup,
  type ImportMode,
} from '../../local/backup';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtDateTime, t } from '../../text/ro';
import { Banner, Button, Dialog, Icon, PasswordField, toast } from '../../ui';
import { explain } from '../forms';
import { backupPasswordStrength } from './backup-password';

const b = t.backup;
const MIN_BACKUP_PASSWORD = 10;

function backupError(err: unknown): string {
  if (err instanceof Error) {
    if (err.message === 'backup_wrong_password') return b.wrongPassword;
    if (err.message === 'backup_invalid') return b.invalidFile;
    if (err.message === 'backup_too_large')
      return 'Copia depășește limita de restaurare. Exportul s-a oprit pentru a evita salvarea unei copii inutilizabile. Datele tale au rămas intacte.';
    if (err instanceof DocumentUnavailableError)
      return (err.gone ? b.documentGone : b.documentUnavailable)(err.documentName, err.dossier);
  }
  return explain(err);
}

export function BackupScreen() {
  const [lastBackupAt, setLastBackupAt] = useState<string>();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [progress, setProgress] = useState('');

  const [file, setFile] = useState<File>();
  const [importPassword, setImportPassword] = useState('');
  const [mode, setMode] = useState<ImportMode>('merge');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [skipped, setSkipped] = useState<string[]>([]);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const modeName = useId();
  const exportTitle = useId();
  const importTitle = useId();

  // Re-read when a backup made on another device syncs into the profile.
  const syncedBackupAt = useEntities((s) => {
    const profile = s.records.get(PROFILE_ID);
    return profile?.kind === 'profile' ? (profile.data.lastBackupAt ?? null) : null;
  });
  const refresh = useCallback(async () => setLastBackupAt(await getLastBackupAt()), []);
  useEffect(() => {
    void Promise.resolve().then(refresh);
  }, [refresh, syncedBackupAt]);

  // Locking unmounts the workspace; also drop the passwords from state on the way out.
  useEffect(
    () => () => {
      setPassword('');
      setRepeat('');
      setImportPassword('');
    },
    [],
  );

  const exportReady = password.length >= MIN_BACKUP_PASSWORD && password === repeat && !exporting;

  async function runExport() {
    if (!exportReady) return;
    const epoch = vault.epoch;
    setExporting(true);
    setExportError('');
    try {
      const blob = await exportBackup(password, (done, total, phase) =>
        setProgress(phase === 'encrypting' ? b.encrypting : b.progress(done, total)),
      );
      if (vault.epoch !== epoch) return;
      downloadBlob(blob, backupFilename(todayIsoDate()));
      await markBackupSaved();
      setPassword('');
      setRepeat('');
      toast(b.exported, { tone: 'success' });
      await refresh();
    } catch (err) {
      setExportError(backupError(err));
    } finally {
      setExporting(false);
      setProgress('');
    }
  }

  async function runImport(chosen: ImportMode) {
    if (!file || !importPassword || importing) return;
    setImporting(true);
    setImportError('');
    setSkipped([]);
    try {
      setProgress(b.verifying);
      const payload = await readBackup(file, importPassword);
      const result = await importBackup(payload, chosen, (done, total) =>
        setProgress(b.progress(done, total)),
      );
      setImportPassword('');
      setFile(undefined);
      setSkipped(result.skippedReceipts);
      toast(b.imported(result.records, result.documents), { tone: 'success' });
    } catch (err) {
      setImportError(backupError(err));
    } finally {
      setImporting(false);
      setProgress('');
    }
  }

  return (
    <div className="stack tf-backup">
      <section className="stack" aria-labelledby={exportTitle}>
        <h2 id={exportTitle}>{b.exportTitle}</h2>
        <p className="muted">{b.exportDescription}</p>
        <p>{lastBackupAt ? b.lastBackup(fmtDateTime(lastBackupAt)) : b.noBackupYet}</p>
        <Banner tone="warning">{b.passwordWarning}</Banner>
        <PasswordField
          label={b.passwordLabel}
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          description={[
            b.passwordAdvice,
            password ? b.strength[backupPasswordStrength(password)] : null,
            b.passwordHint(password.length),
          ]
            .filter(Boolean)
            .join(' · ')}
        />
        <PasswordField
          label={b.passwordRepeatLabel}
          autoComplete="new-password"
          value={repeat}
          onChange={setRepeat}
          errorMessage={repeat && repeat !== password ? t.access.mismatch : undefined}
        />
        {exportError && <Banner tone="danger">{exportError}</Banner>}
        <div className="actions">
          <Button
            variant="primary"
            isDisabled={!exportReady}
            loading={exporting}
            onPress={() => void runExport()}
          >
            <Icon name="download" className="tf-icon-sm" />
            {b.exportAction}
          </Button>
        </div>
      </section>

      <section className="stack" aria-labelledby={importTitle}>
        <h2 id={importTitle}>{b.importTitle}</h2>
        <p className="muted">{b.importDescription}</p>
        <div className="tf-backup-file">
          <input
            ref={fileInput}
            type="file"
            hidden
            accept="application/json,.json"
            aria-label={b.chooseFile}
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? undefined);
              setImportError('');
              event.target.value = '';
            }}
          />
          <Button variant="secondary" onPress={() => fileInput.current?.click()}>
            <Icon name="fileText" className="tf-icon-sm" />
            {b.chooseFile}
          </Button>
          <span className="muted">{file ? file.name : b.noFile}</span>
        </div>
        <PasswordField
          label={b.importPasswordLabel}
          autoComplete="off"
          value={importPassword}
          onChange={setImportPassword}
        />
        <fieldset className="stack">
          <legend>{b.modeLabel}</legend>
          <div className="choices">
            <label className="check">
              <input
                type="radio"
                name={modeName}
                checked={mode === 'merge'}
                onChange={() => setMode('merge')}
              />
              {b.modeMerge}
            </label>
            <label className="check">
              <input
                type="radio"
                name={modeName}
                checked={mode === 'replace'}
                onChange={() => setMode('replace')}
              />
              {b.modeReplace}
            </label>
          </div>
        </fieldset>
        {importError && <Banner tone="danger">{importError}</Banner>}
        {skipped.length > 0 && <Banner tone="warning">{b.skippedReceipts(skipped)}</Banner>}
        <div className="actions">
          <Button
            variant="primary"
            isDisabled={!file || !importPassword}
            loading={importing}
            onPress={() => (mode === 'replace' ? setConfirmReplace(true) : void runImport('merge'))}
          >
            {b.importAction}
          </Button>
        </div>
      </section>

      <p className="muted" aria-live="polite">
        {progress}
      </p>

      <Dialog
        isOpen={confirmReplace}
        onOpenChange={setConfirmReplace}
        title={b.replaceTitle}
        footer={
          <>
            <Button variant="secondary" onPress={() => setConfirmReplace(false)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="danger"
              onPress={() => {
                setConfirmReplace(false);
                void runImport('replace');
              }}
            >
              {b.replaceConfirm}
            </Button>
          </>
        }
      >
        <p>{b.replaceDescription}</p>
      </Dialog>
    </div>
  );
}
