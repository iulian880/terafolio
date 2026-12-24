import { useEffect, useId, useRef, useState } from 'react';
import { MAX_LOGO_BYTES } from '@terafolio/shared';
import { createPreviewUrl, revokePreviewUrl } from '../../lib/download-urls';
import { selectProfile, useEntities } from '../../local/entities';
import { loadPracticeLogo, removePracticeLogo, uploadPracticeLogo } from '../../local/logo';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Button, toast } from '../../ui';

const p = t.profile;

/** Object URL of the decrypted practice logo; revoked on change, unmount and vault lock. */
export function usePracticeLogoUrl(): string | null {
  const blobId = useEntities((state) => selectProfile(state).logoBlobId ?? null);
  const [shown, setShown] = useState<{ blobId: string; url: string } | null>(null);
  useEffect(() => {
    let live = true;
    let created: string | null = null;
    if (blobId) {
      const epoch = vault.epoch;
      void loadPracticeLogo().then((logo) => {
        if (!live || !logo || vault.epoch !== epoch || !vault.isUnlocked()) return;
        created = createPreviewUrl(new Blob([new Uint8Array(logo.bytes)], { type: logo.mime }));
        setShown({ blobId, url: created });
      });
    }
    return () => {
      live = false;
      if (created) revokePreviewUrl(created);
    };
  }, [blobId]);
  return shown && shown.blobId === blobId ? shown.url : null;
}

function errorText(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'file_too_large') return p.logoMaxSizeError;
  if (code === 'unsupported_file_type' || code === 'empty_file') return p.logoTypeError;
  return p.logoUploadError;
}

export function PracticeLogoField() {
  const hasLogo = useEntities((state) => !!selectProfile(state).logoBlobId);
  const url = usePracticeLogoUrl();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const id = useId();

  async function run(task: () => Promise<void>, success: string) {
    setBusy(true);
    setError(undefined);
    const epoch = vault.epoch;
    try {
      await task();
      if (vault.epoch === epoch) toast(success, { tone: 'success' });
    } catch (err) {
      if (vault.epoch === epoch) setError(errorText(err));
    } finally {
      if (vault.epoch === epoch) setBusy(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      setError(p.logoMaxSizeError);
      return;
    }
    await run(
      async () => uploadPracticeLogo(new Uint8Array(await file.arrayBuffer()), file.type),
      p.logoSavedToast,
    );
  }

  return (
    <fieldset className="tf-logo-field" aria-describedby={id + 'hint'}>
      <legend>{p.logoTitle}</legend>
      <p id={id + 'hint'} className="muted">
        {p.logoHint}
      </p>
      <div className="tf-logo-row">
        <div className="tf-logo-preview" data-empty={!url}>
          {url ? <img src={url} alt={p.logoPreviewAlt} /> : null}
        </div>
        <div className="actions">
          <input
            ref={input}
            type="file"
            hidden
            accept="image/png,image/jpeg"
            aria-label={hasLogo ? p.logoReplace : p.logoUpload}
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          <Button variant="secondary" isDisabled={busy} onPress={() => input.current?.click()}>
            {hasLogo ? p.logoReplace : p.logoUpload}
          </Button>
          {hasLogo && (
            <Button
              variant="ghost"
              isDisabled={busy}
              onPress={() => void run(removePracticeLogo, p.logoRemovedToast)}
            >
              {p.logoRemove}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p className="tf-field-error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
