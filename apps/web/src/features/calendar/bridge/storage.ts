import { b64u } from '@terafolio/shared';
import { localDb } from '../../../local/db';
import { vault } from '../../../local/vault';
import type { ManagedLink } from './engine';
import type { Provider } from './service';

export type Credential =
  | { provider: 'apple'; email: string; password: string }
  | { provider: 'google'; refreshToken: string };
interface Mapping {
  secret: string;
  links: ManagedLink[];
}
export interface Connection extends Mapping {
  credential: Credential;
  calendar: string;
  syncedAt?: number;
  attemptedAt?: number;
  suspended?: boolean;
}

export const keyFor = (p: Provider) => 'calendar-device-v1:' + p;
type Archive = (Mapping & { binding: string })[];
async function binding(c: Connection) {
  if (c.credential.provider === 'google') return c.calendar;
  const bytes = new TextEncoder().encode(
    JSON.stringify([c.credential.email.trim().toLowerCase(), c.calendar.toLowerCase()]),
  );
  return b64u.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
}

// Bound both to a vault epoch and to the exact encrypted row that was read.
// On browsers without Web Locks, a stale task cannot re-create a disconnected
// account or overwrite a more recent checkpoint in another tab.
export async function openStorage(p: Provider, current: () => boolean) {
  const owner = vault.userId,
    device = vault.deviceId;
  const key = keyFor(p);
  const archiveKey = key + ':history';
  const identity = (name: string) => name + ':' + device;
  const assertCurrent = () => {
    if (!current() || !owner || vault.userId !== owner || !device || vault.deviceId !== device)
      throw Error('expired');
  };
  async function read() {
    assertCurrent();
    const [user, local, row] = await localDb.meta.bulkGet(['userId', 'deviceId', key]);
    assertCurrent();
    if (user?.value !== owner || local?.value !== device) throw Error('expired');
    return row?.value;
  }
  let expected = await read();
  async function check() {
    if ((await read()) !== expected) throw Error('stale');
    assertCurrent();
  }
  const seal = async (name: string, value: unknown) =>
    JSON.stringify(await vault.sealPrivate(identity(name), value));
  const open = async (name: string, value: number | string) =>
    vault.openPrivate(identity(name), JSON.parse(String(value)));
  async function load() {
    if (expected === undefined) return;
    const data = (await open(key, expected)) as Connection;
    assertCurrent();
    if (
      data?.credential?.provider !== p ||
      !Array.isArray(data.links) ||
      !data.secret ||
      !data.calendar
    )
      throw Error('invalid');
    return data;
  }
  async function persist(c: Connection | undefined, history?: Archive) {
    assertCurrent();
    const value = c ? await seal(key, c) : undefined;
    const saved = history ? await seal(archiveKey, history) : undefined;
    await localDb.transaction('rw', localDb.meta, async () => {
      await check();
      if (value === undefined) await localDb.meta.delete(key);
      else await localDb.meta.put({ key, value });
      if (saved) await localDb.meta.put({ key: archiveKey, value: saved });
      assertCurrent();
    });
    expected = value;
    assertCurrent();
  }
  // Providers can reuse existing private calendars. Forget the credential on
  // disconnect, but retain the encrypted, device-local key map so reconnecting
  // to that exact calendar doesn't create a second copy of every appointment.
  async function history(): Promise<Archive> {
    const row = await localDb.meta.get(archiveKey);
    if (!row) return [];
    const data = await open(archiveKey, row.value);
    if (!Array.isArray(data)) throw Error('invalid');
    return data as Archive;
  }
  async function connect(c: Connection) {
    const id = await binding(c);
    const prior = (await history()).find((old) => old.binding === id);
    if (prior) {
      c.secret = prior.secret;
      c.links = prior.links;
    }
    await persist(c);
  }
  async function disconnect(c: Connection | undefined) {
    if (c) {
      const id = await binding(c);
      const others =
        c.credential.provider === 'apple'
          ? (await history()).filter((old) => old.binding !== id).slice(0, 3)
          : [];
      await persist(undefined, [{ binding: id, secret: c.secret, links: c.links }, ...others]);
    } else await persist(undefined);
  }
  async function previousCalendar() {
    return p === 'google' ? (await history())[0]?.binding : undefined;
  }
  return { load, check, persist, connect, disconnect, previousCalendar };
}
