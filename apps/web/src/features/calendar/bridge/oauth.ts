import { b64u } from '@terafolio/shared';
import { vault } from '../../../local/vault';

function nonce() {
  return b64u.encode(crypto.getRandomValues(new Uint8Array(32)));
}
const chan = (state: string) => 'tf-oauth-' + state;
export const availableGoogleClient = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 512 &&
  /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(value);

export async function beginGoogle(clientId: string, signal: AbortSignal) {
  if (signal.aborted || !vault.isUnlocked()) throw Error('expired');
  if (!availableGoogleClient(clientId)) throw Error('disabled');
  if (typeof BroadcastChannel === 'undefined') throw Error('unsupported');
  const epoch = vault.epoch;
  const current = () => !signal.aborted && vault.isUnlocked() && epoch === vault.epoch;
  const popup = window.open('about:blank', '_blank');
  if (!popup) throw Error('popup');
  try {
    popup.opener = null;
    const verifier = nonce(),
      state = nonce();
    const challenge = b64u.encode(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
    );
    const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    auth.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: location.origin + '/calendar/google',
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/calendar.app.created',
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString();
    if (!current()) throw Error('expired');
    const code = await new Promise<string>((resolve, reject) => {
      const listen = new BroadcastChannel(chan(state));
      const finish = (code?: string) => {
        clearTimeout(timer);
        off();
        listen.close();
        signal.removeEventListener('abort', cancel);
        if (code && code.length <= 4096 && /^[!-~]+$/.test(code) && current()) resolve(code);
        else reject(Error('cancel'));
      };
      const cancel = () => finish();
      const off = vault.onLock(cancel);
      const timer = setTimeout(cancel, 180000);
      listen.onmessage = ({ data }) => {
        if (data?.state !== state) return;
        listen.postMessage({ received: true });
        finish(typeof data.code === 'string' ? data.code : undefined);
      };
      signal.addEventListener('abort', cancel, { once: true });
      try {
        popup.location.replace(auth.href);
      } catch {
        cancel();
      }
    });
    if (!current()) throw Error('expired');
    return { op: 'connect' as const, provider: 'google' as const, verifier, code };
  } finally {
    popup.close();
  }
}

export function googleCallback() {
  const query = new URLSearchParams(location.search);
  history.replaceState(null, '', '/calendar/google');
  return { state: query.get('state'), code: query.get('code') };
}
export function deliverGoogleCallback(
  { state, code }: ReturnType<typeof googleCallback>,
  show: (s: string) => void,
) {
  if (!state || !/^[a-zA-Z0-9_-]{43}$/.test(state) || typeof BroadcastChannel === 'undefined') {
    show('Conectarea nu mai este disponibilă. Revino în calendar.');
    return;
  }
  const sender = new BroadcastChannel(chan(state));
  const timer = setTimeout(() => {
    sender.close();
    show('Revino în fila Terafolio și reia conectarea dacă aceasta a expirat.');
  }, 4500);
  sender.onmessage = ({ data }) => {
    if (!data?.received) return;
    clearTimeout(timer);
    sender.close();
    show(code ? 'Revino în calendarul din Terafolio.' : 'Conectarea a fost anulată.');
    window.close();
  };
  sender.postMessage({ state, code });
  return () => {
    sender.close();
    clearTimeout(timer);
  };
}
