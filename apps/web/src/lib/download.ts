import { createDownloadUrl } from './download-urls';

export function downloadBlob(blob: Blob, filename: string) {
  const url = createDownloadUrl(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  try {
    a.click();
  } finally {
    a.remove();
  }
}
