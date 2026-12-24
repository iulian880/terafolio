import {
  b64u,
  B64u32,
  PortalView,
  utf8,
  type Envelope,
  type PortalGuestCommand,
} from '@terafolio/shared';
import { z } from 'zod';
import { open, seal } from '../../crypto/aead';
import { importDek } from '../../crypto/dek';
import { hkdf } from '../../crypto/kdf';
import { PublishedPage, PatientReply, sameTime, type PatientSession } from './model';

export interface Access {
  session: PatientSession;
  refresh: () => Promise<Access>;
  send: (reply: PatientReply) => Promise<Access>;
}
export const Invitation = z
  .object({ secret: B64u32, code: z.string().regex(/^[0-9]{8}$/) })
  .strict();
export type Invitation = z.infer<typeof Invitation>;

export function readInvite() {
  const m = /^#v1\.([a-zA-Z0-9_-]{43})$/.exec(location.hash);
  history.replaceState(null, '', '/portal');
  return m?.[1] ?? null;
}
export function generateInvite(): Invitation {
  const secret = b64u.encode(crypto.getRandomValues(new Uint8Array(32)));
  let code = '';
  while (code.length < 8) {
    for (const word of crypto.getRandomValues(new Uint32Array(2))) {
      if (word < 4294960000 && code.length < 8) code += String(word % 10000).padStart(4, '0');
    }
  }
  return { secret, code };
}

export async function deriveAccess(input: Invitation) {
  const { secret, code } = Invitation.parse(input);
  const root = b64u.decode(secret);
  const locator = b64u.encode(await hkdf(root, 'tf/portal/v1/locator'));
  const pinKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(code),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const pin = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', iterations: 600000, hash: 'SHA-256', salt: new Uint8Array(root) },
      pinKey,
      256,
    ),
  );
  // Both factors are required. No derived decryption key is sent to the relay.
  const raw = await hkdf(root, 'tf/portal/v1/payload', pin);
  try {
    return {
      locator,
      proof: b64u.encode(await hkdf(root, 'tf/portal/v1/auth', pin)),
      key: await importDek(raw),
    };
  } finally {
    root.fill(0);
    pin.fill(0);
    raw.fill(0);
  }
}
type Keys = Awaited<ReturnType<typeof deriveAccess>>;
const context = (k: Keys, kind: 'page' | 'reply') => 'tf/portal/v1/' + k.locator + '/' + kind;
export async function encodeContent(
  keys: Keys,
  kind: 'page' | 'reply',
  data: PublishedPage | PatientReply,
) {
  const canonical = (kind === 'page' ? PublishedPage : PatientReply).parse(data);
  const bytes = utf8(JSON.stringify(canonical));
  try {
    if (bytes.byteLength > (kind === 'page' ? 49000 : 24400)) throw Error('limit');
    return await seal(keys.key, bytes, context(keys, kind));
  } finally {
    bytes.fill(0);
  }
}
async function decode(keys: Keys, kind: 'page' | 'reply', env: Envelope): Promise<unknown> {
  const bytes = await open(keys.key, env, context(keys, kind));
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } finally {
    bytes.fill(0);
  }
}
export async function readPage(keys: Keys, view: PortalView): Promise<PatientSession> {
  if (view.locator !== keys.locator || Date.parse(view.expiresAt) <= Date.now())
    throw Error('denied');
  return {
    page: PublishedPage.parse(await decode(keys, 'page', view.page)),
    reply: view.reply ? PatientReply.parse(await decode(keys, 'reply', view.reply)) : null,
    expiresAt: view.expiresAt,
    revision: view.revision,
  };
}

async function guest(command: PortalGuestCommand) {
  let res: Response;
  try {
    res = await fetch('/api/portal/guest', {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      mode: 'cors',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(18000),
    });
  } catch {
    throw Error('network');
  }
  if (!res.ok) {
    if (res.status === 409) throw Error('stale');
    if (res.status === 429 || res.status === 413) throw Error('limit');
    throw Error(res.status >= 500 ? 'network' : 'denied');
  }
  const parsed = PortalView.safeParse(await res.json());
  if (!parsed.success) throw Error('invalid');
  return parsed.data;
}
export async function openPatient(secret: string, code: string): Promise<Access> {
  if (!Invitation.safeParse({ secret, code }).success) throw Error('denied');
  const keys = await deriveAccess({ secret, code });
  const { locator, proof } = keys;
  const refresh = async () => connect(await guest({ op: 'open', locator, proof }));
  async function connect(view: PortalView): Promise<Access> {
    const session = await readPage(keys, view).catch(() => {
      throw Error('denied');
    });
    async function send(data: PatientReply) {
      if (
        data.publishedAt !== session.page.publishedAt ||
        data.answers.some((a) => !session.page.visits.some((v) => v.key === a.key)) ||
        data.scales?.some((s) => !session.page.scales?.includes(s.scale)) ||
        (data.request && !session.page.times?.slots.some((s) => sameTime(s, data.request)))
      )
        throw Error('stale');
      const reply = await encodeContent(keys, 'reply', data);
      return connect(
        await guest({ op: 'reply', locator, proof, revision: session.revision, reply }),
      );
    }
    return { session, send, refresh };
  }
  return refresh();
}
