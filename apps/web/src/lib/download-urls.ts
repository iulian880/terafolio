const downloads = new Map<string, ReturnType<typeof setTimeout>>();

function revoke(url: string) {
  clearTimeout(downloads.get(url));
  downloads.delete(url);
  URL.revokeObjectURL(url);
}

export function revokeDownloads() {
  for (const url of downloads.keys()) revoke(url);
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
