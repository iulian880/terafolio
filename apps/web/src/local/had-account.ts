/**
 * A tiny non-clinical mark that survives logout (unlike IndexedDB, which `wipeLocal` clears):
 * it tells the router this device has had an account, so a signed-out device goes straight to
 * sign-in instead of the landing page. Deleting the account forgets it. Unusable storage
 * (private mode, blocked) reads as "never had an account".
 */
export const HAD_ACCOUNT_KEY = 'dc-a-avut-cont';

export function hadAccountHere(): boolean {
  try {
    return localStorage.getItem(HAD_ACCOUNT_KEY) === '1';
  } catch {
    return false;
  }
}

export function markHadAccount(): void {
  try {
    localStorage.setItem(HAD_ACCOUNT_KEY, '1');
  } catch {
    // Storage unavailable: the device simply shows the landing page next time.
  }
}

export function forgetHadAccount(): void {
  try {
    localStorage.removeItem(HAD_ACCOUNT_KEY);
  } catch {
    // Storage unavailable: nothing to forget.
  }
}
