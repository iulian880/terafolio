import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ACCOUNT_BLOB_QUOTA_BYTES,
  ALLOWED_DOCUMENT_MIMES,
  MAX_DOCUMENT_BYTES,
  detectSafeFileMime,
  type BlobQuotaResponse,
} from '@dc/shared';
import { ApiError } from '../../api/client';
import { createDownloadUrl } from '../../lib/download-urls';
import { downloadBlob } from '../../lib/download';
import {
  createDocumentRecord,
  deleteDocumentRecord,
  downloadEncryptedBlob,
  getBlobQuota,
  getCachedBlobIds,
  pinBlobOffline,
} from '../../local/blob-store';
import { selectDocumentsForClient, useEntities, type DocumentRecord } from '../../local/entities';
import { vault } from '../../local/vault';
import { fmtDate, t } from '../../text/ro';
import { Banner, Button, Dialog, Icon, toast } from '../../ui';
import './documents.css';

const d = t.documents;
const MB = 1024 * 1024;
const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp,text/plain,.txt';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < MB) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / MB).toFixed(1).replace('.', ',') + ' MB';
}

function uploadErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 413) return d.quotaExceeded;
  const code = error instanceof Error ? error.message : '';
  if (code === 'file_too_large') return d.fileTooLarge;
  if (code === 'unsupported_file_type' || code === 'empty_file') return d.unsupportedType;
  return d.toasts.uploadError;
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

export function DocumentsTab({ clientId }: { clientId: string }) {
  const documents = useEntities(useShallow((state) => selectDocumentsForClient(state, clientId)));
  const [quota, setQuota] = useState<BlobQuotaResponse>();
  const [cached, setCached] = useState<Map<string, { pinned: boolean }>>(new Map());
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string>();
  const [error, setError] = useState<string>();
  const [pendingDelete, setPendingDelete] = useState<DocumentRecord>();
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const epoch = useRef(vault.epoch);
  const live = useRef(true);
  const current = () => live.current && vault.isUnlocked() && vault.epoch === epoch.current;

  const refresh = useCallback(async () => {
    const ids = await getCachedBlobIds().catch(() => new Map<string, { pinned: boolean }>());
    if (current()) setCached(ids);
    if (!online()) return;
    const q = await getBlobQuota().catch(() => undefined);
    if (q && current()) setQuota(q);
  }, []);

  useEffect(() => {
    live.current = true;
    void Promise.resolve().then(refresh);
    return () => {
      live.current = false;
    };
  }, [refresh]);

  async function onFile(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file) return;
    setError(undefined);
    if (file.size > MAX_DOCUMENT_BYTES) return setError(d.fileTooLarge);
    if (!online()) return setError(d.offlineUploadBlocked);
    setUploading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await createDocumentRecord(clientId, { name: file.name, mime: file.type, bytes });
      if (!current()) return;
      toast(d.toasts.uploaded, { tone: 'success' });
      await refresh();
    } catch (err) {
      if (current()) setError(uploadErrorText(err));
    } finally {
      if (current()) setUploading(false);
    }
  }

  async function fetchFile(doc: DocumentRecord): Promise<Blob | null> {
    try {
      const bytes = await downloadEncryptedBlob(doc.data.blobId);
      if (!current()) return null;
      void refresh();
      const plain = new Uint8Array(bytes);
      // Re-sniff the decrypted bytes: the synced record's MIME is not trusted to render same-origin.
      const detected = detectSafeFileMime(plain, doc.data.mime);
      const safe =
        detected && (ALLOWED_DOCUMENT_MIMES as readonly string[]).includes(detected)
          ? detected
          : null;
      return new Blob([plain], { type: safe ?? 'application/octet-stream' });
    } catch (err) {
      if (current()) {
        const offline = err instanceof Error && err.message === 'offline_not_cached';
        toast(offline ? d.offlineUnavailable : d.toasts.downloadError, { tone: 'danger' });
      }
      return null;
    }
  }

  async function act(doc: DocumentRecord, action: 'open' | 'download' | 'pin') {
    if (busyId) return;
    setBusyId(doc.id);
    try {
      if (action === 'pin') {
        const pinned = !cached.get(doc.data.blobId)?.pinned;
        try {
          await pinBlobOffline(doc.data.blobId, pinned);
          if (current()) toast(pinned ? d.toasts.pinned : d.toasts.unpinned, { tone: 'success' });
        } catch (err) {
          if (current()) {
            const offline = err instanceof Error && err.message === 'offline_not_cached';
            toast(offline ? d.offlineUnavailable : d.toasts.downloadError, { tone: 'danger' });
          }
        }
        await refresh();
        return;
      }
      const blob = await fetchFile(doc);
      if (!blob || !current()) return;
      // Anything that fails the content check is only ever saved, never opened in the app's origin.
      if (action === 'download' || blob.type === 'application/octet-stream')
        downloadBlob(blob, doc.data.name);
      else window.open(createDownloadUrl(blob), '_blank', 'noopener');
    } finally {
      if (live.current) setBusyId(undefined);
    }
  }

  async function confirmDelete() {
    const doc = pendingDelete;
    setPendingDelete(undefined);
    if (!doc) return;
    try {
      await deleteDocumentRecord(doc.id);
      if (!current()) return;
      toast(d.toasts.deleted, { tone: 'success' });
      await refresh();
    } catch {
      if (current()) toast(t.errors.unknown, { tone: 'danger' });
    }
  }

  const limitMb = Math.round((quota?.quotaBytes ?? ACCOUNT_BLOB_QUOTA_BYTES) / MB);
  const ratio = quota ? quota.usedBytes / quota.quotaBytes : 0;

  return (
    <div className="dc-documents-tab">
      <div className="dc-documents-toolbar">
        <div className="dc-documents-quota">
          <span className="dc-documents-quota-title">{d.quotaTitle}</span>
          {quota ? (
            <>
              <meter
                min={0}
                max={quota.quotaBytes}
                value={quota.usedBytes}
                aria-label={d.quotaTitle}
              />
              <span className="muted">
                {d.quotaUsage((quota.usedBytes / MB).toFixed(1).replace('.', ','), limitMb)}
              </span>
            </>
          ) : (
            <span className="muted">{t.settings.unknown}</span>
          )}
        </div>
        <div className="dc-documents-upload">
          <input
            ref={input}
            type="file"
            hidden
            accept={ACCEPT}
            aria-label={d.uploadAction}
            aria-describedby={hintId}
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          <Button variant="primary" isDisabled={uploading} onPress={() => input.current?.click()}>
            <Icon name="upload" className="dc-icon-sm" />
            {uploading ? d.uploading : d.uploadAction}
          </Button>
          <span id={hintId} className="muted dc-documents-hint">
            {d.allowedTypesHint}
          </span>
        </div>
      </div>
      {ratio >= 1 ? (
        <Banner tone="danger">{d.quotaExceeded}</Banner>
      ) : ratio >= 0.9 ? (
        <Banner tone="warning">{d.quotaWarning}</Banner>
      ) : null}
      {error && <Banner tone="danger">{error}</Banner>}

      {documents.length === 0 ? (
        <div className="dc-dossier-empty">
          <h3>{d.emptyTitle}</h3>
          <p className="muted">{d.emptyDescription}</p>
        </div>
      ) : (
        <ul className="dc-document-list" aria-label={d.listLabel}>
          {documents.map((doc) => {
            const pinned = !!cached.get(doc.data.blobId)?.pinned;
            const busy = busyId === doc.id;
            return (
              <li key={doc.id} className="dc-document-row">
                <span className="dc-document-icon" aria-hidden="true">
                  <Icon name="paperclip" className="dc-icon-sm" />
                </span>
                <div className="dc-document-meta">
                  <strong className="dc-document-name">{doc.data.name}</strong>
                  <span className="muted">
                    {formatBytes(doc.data.size)} · {fmtDate(doc.createdAt)}
                    {pinned ? <span className="dc-document-badge"> · {d.pinnedBadge}</span> : null}
                  </span>
                </div>
                <div className="dc-document-actions">
                  <button
                    type="button"
                    className="dc-document-btn"
                    aria-label={d.openLabel(doc.data.name)}
                    disabled={busy}
                    onClick={() => void act(doc, 'open')}
                  >
                    <Icon name="externalLink" className="dc-icon-sm" />
                  </button>
                  <button
                    type="button"
                    className="dc-document-btn"
                    aria-label={d.downloadLabel(doc.data.name)}
                    disabled={busy}
                    onClick={() => void act(doc, 'download')}
                  >
                    <Icon name="download" className="dc-icon-sm" />
                  </button>
                  <button
                    type="button"
                    className="dc-document-btn"
                    aria-label={d.pinOffline + ': ' + doc.data.name}
                    aria-pressed={pinned}
                    disabled={busy}
                    onClick={() => void act(doc, 'pin')}
                  >
                    <Icon name={pinned ? 'pinFilled' : 'pin'} className="dc-icon-sm" />
                  </button>
                  <button
                    type="button"
                    className="dc-document-btn dc-document-btn-danger"
                    aria-label={d.deleteLabel(doc.data.name)}
                    disabled={busy}
                    onClick={() => setPendingDelete(doc)}
                  >
                    <Icon name="trash" className="dc-icon-sm" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        isOpen={pendingDelete !== undefined}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(undefined);
        }}
        title={d.deleteConfirmTitle}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onPress={() => setPendingDelete(undefined)}>
              {t.common.cancel}
            </Button>
            <Button variant="danger" onPress={() => void confirmDelete()}>
              {t.common.delete}
            </Button>
          </>
        }
      >
        <p>{pendingDelete ? d.deleteConfirmDescription(pendingDelete.data.name) : null}</p>
      </Dialog>
    </div>
  );
}
