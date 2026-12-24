import { MAX_DOCUMENT_BYTES } from '@terafolio/shared';
import { ApiError } from '../../api/client';
import { createDocumentRecord } from '../../local/blob-store';
import { t } from '../../text/ro';

const d = t.documents;

export const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

/** Encrypts a file and adds it to the dossier. Answers with the reason when it was not taken. */
export async function fileDocument(
  clientId: string,
  file: File,
  name = file.name,
): Promise<string | undefined> {
  if (file.size > MAX_DOCUMENT_BYTES) return d.fileTooLarge;
  if (!online()) return d.offlineUploadBlocked;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await createDocumentRecord(clientId, { name, mime: file.type, bytes });
    return undefined;
  } catch (error) {
    if (error instanceof ApiError && error.status === 413) return d.quotaExceeded;
    const code = error instanceof Error ? error.message : '';
    if (code === 'file_too_large') return d.fileTooLarge;
    if (code === 'unsupported_file_type' || code === 'empty_file') return d.unsupportedType;
    return d.toasts.uploadError;
  }
}
