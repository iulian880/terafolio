/**
 * Moves a setting this browser saved before 2026-12-24, when the product's internal names changed
 * (docs/redenumire-terafolio.md). Every module does it for its own key, before the first read.
 */
export function adoptKey(
  storage: 'localStorage' | 'sessionStorage',
  from: string,
  to: string,
): void {
  try {
    const store = globalThis[storage];
    const value = store.getItem(from);
    if (value === null) return;
    if (store.getItem(to) === null) store.setItem(to, value);
    store.removeItem(from);
  } catch {
    // Storage unavailable: the setting starts from its default.
  }
}
