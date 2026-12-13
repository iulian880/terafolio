import { downloadBlob } from './download';

export async function shareOrDownloadPdf(
  blob: Blob,
  filename: string,
  title: string,
  current = () => true,
) {
  if (!current()) return;
  try {
    if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
      const files = [new File([blob], filename, { type: 'application/pdf' })];
      if (navigator.canShare({ files })) {
        await navigator.share({ files, title });
        return;
      }
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return;
  }
  if (current()) downloadBlob(blob, filename);
}
