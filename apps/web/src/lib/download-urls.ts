const downloads = new Map<string, ReturnType<typeof setTimeout>>();

function revoke(url: string) {
  clearTimeout(downloads.get(url));
  downloads.delete(url);
  URL.revokeObjectURL(url);
}

export function revokeDownloads() {
  for (const url of [...downloads.keys()]) revoke(url);
  revokePreviews();
}

globalThis.window?.addEventListener('pagehide', revokeDownloads);

export function createDownloadUrl(blob: Blob) {
  const url = URL.createObjectURL(blob);
  downloads.set(
    url,
    setTimeout(() => revoke(url), 30000),
  );
  return url;
}

const previews = new Set<string>();

/** Long-lived object URL (e.g. a logo preview); revoked by its owner or on lock/pagehide. */
export function createPreviewUrl(blob: Blob) {
  const url = URL.createObjectURL(blob);
  previews.add(url);
  return url;
}

export function revokePreviewUrl(url: string) {
  if (previews.delete(url)) URL.revokeObjectURL(url);
}

export function revokePreviews() {
  for (const url of [...previews]) revokePreviewUrl(url);
}
