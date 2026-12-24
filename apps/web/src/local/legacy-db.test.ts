import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalDb, type RecordRow } from './db';
import { adoptLegacyDb, leaveLegacyDb } from './legacy-db';

const OLD = 'dosare-clienti';
let db: LocalDb;
beforeEach(() => {
  db = new LocalDb('terafolio-test');
  db.on('ready', adoptLegacyDb, true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  db.close();
  await Dexie.delete(db.name);
  await Dexie.delete(OLD);
});

/** The database exactly as the versions before 2026-12-24 declared it. */
function oldDb(version: 1 | 2 | 3 = 3) {
  const old = new Dexie(OLD);
  old.version(1).stores({ records: 'id, dirty', meta: 'key', device: 'key' });
  if (version > 1)
    old.version(2).stores({
      records: '&id, seq, dirty',
      meta: '&key',
      device: '&key',
      blobs: '&id, lastAccessedAt, pinned',
    });
  if (version > 2) old.version(3).stores({ shortcut: '&userId' });
  return old;
}
const row = (id: string, dirty: 0 | 1, iv = 'iv-' + id): RecordRow => ({
  id,
  seq: 4,
  env: { v: 1, iv, ct: 'ct' },
  deleted: false,
  dirty,
  baseEnv: null,
  baseSeq: 4,
  baseDeleted: false,
});
const owner = (value: string) => ({ key: 'userId', value });
const document = (id: string) => ({
  id,
  iv: new Uint8Array(12),
  ciphertext: new Uint8Array([1, 2, 3]),
  size: 3,
  lastAccessedAt: 1,
  pinned: 1 as const,
});
async function fill(target: Dexie, tables: Record<string, unknown[]>) {
  for (const [name, rows] of Object.entries(tables)) await target.table(name).bulkPut(rows);
  target.close();
}
const stillThere = () => Dexie.exists(OLD);
async function contents() {
  const old = oldDb();
  const tables: Record<string, unknown[]> = {};
  for (const table of old.tables) tables[table.name] = await table.toArray();
  old.close();
  return tables;
}

describe('a browser that still has the database under its old name', () => {
  it('finds everything in the new one: unsynced edits, PIN, device key, documents', async () => {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const key = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
    const derive = (k: CryptoKey) =>
      crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(1), info: new Uint8Array(1) },
        k,
        256,
      );
    const pin = { key: 'pin', userId: 'ana', pinSalt: new Uint8Array([7]), failures: 2 };
    await fill(oldDb(), {
      records: [row('synced', 0), row('edited', 1)],
      meta: [owner('ana'), { key: 'deviceId', value: 'd1' }, { key: 'lastSeq', value: 4 }],
      device: [pin],
      shortcut: [{ userId: 'ana', key, wrapped: { v: 1, iv: 'i', ct: 'c' } }],
      blobs: [document('consent')],
    });

    expect(await db.records.toArray()).toEqual([row('edited', 1), row('synced', 0)]);
    expect(await db.records.where('dirty').equals(1).primaryKeys()).toEqual(['edited']);
    expect((await db.meta.toArray()).map((m) => m.value)).toEqual(['d1', 4, 'ana']);
    expect(await db.device.get('pin')).toEqual(pin);
    expect(await db.blobs.get('consent')).toEqual(document('consent'));
    const moved = await db.shortcut.get('ana');
    if (!moved) throw Error('no device key');
    expect(moved.key.extractable).toBe(false);
    expect(await derive(moved.key)).toEqual(await derive(key));
    expect(await stillThere()).toBe(false);
  });

  it.each([1, 2] as const)('also from a device last used at schema version %i', async (version) => {
    await fill(oldDb(version), { records: [row('a', 1)], meta: [owner('ana')] });
    expect(await db.records.toArray()).toEqual([row('a', 1)]);
    expect(await stillThere()).toBe(false);
  });

  it('leaves out a device key that the browser can no longer read, instead of never starting', async () => {
    await fill(oldDb(), {
      records: [row('a', 1)],
      meta: [owner('ana')],
      shortcut: [{ userId: 'ana', key: 'lost' }],
    });
    // Safari answers with null for a row whose key it cannot decrypt.
    const table = Dexie.prototype.table;
    vi.spyOn(Dexie.prototype, 'table').mockImplementation(function (this: Dexie, ...args) {
      const found = table.apply(this, args as [string]);
      if (args[0] === 'shortcut' && this.name === OLD)
        vi.spyOn(found, 'toArray').mockReturnValue(Dexie.Promise.resolve([null]));
      return found;
    });
    expect(await db.records.toArray()).toEqual([row('a', 1)]);
    expect((await db.meta.get('userId'))?.value).toBe('ana');
    expect(await db.shortcut.count()).toBe(0);
    vi.restoreAllMocks();
    expect(await stillThere()).toBe(false);
  });

  it('starts normally when the browser was closed while creating the old one', async () => {
    await new Promise((resolve) => {
      indexedDB.open(OLD, 1).onsuccess = (event) => {
        (event.target as IDBOpenDBRequest).result.close();
        resolve(null);
      };
    });
    expect(await db.meta.count()).toBe(0);
    expect(await stillThere()).toBe(false);
  });

  it('leaves nothing behind after a sign-out, and creates nothing on a new device', async () => {
    expect(await db.meta.count()).toBe(0);
    expect(await stillThere()).toBe(false);
    db.close({ disableAutoOpen: false });
    await fill(oldDb(), {});
    await oldDb().open();
    expect(await db.meta.count()).toBe(0);
    expect(await stillThere()).toBe(false);
  });
});

describe('a tab with the older version is still open', () => {
  /** Holds the lock of an unlocked tab until told to lock, then saves its last edit, like the app. */
  async function openTab({ answers }: { answers: boolean }) {
    let release = () => {};
    await new Promise<void>((held) => {
      void navigator.locks.request('dc-replica', { mode: 'shared' }, () => {
        held();
        return new Promise<void>((done) => (release = done));
      });
    });
    const channel = new BroadcastChannel('dc-lock');
    channel.onmessage = async (event) => {
      if (!answers || event.data?.type !== 'lock' || event.data.tab === 'old-tab') return;
      await fill(oldDb(), { records: [row('last-edit', 1)] });
      release();
    };
    return () => {
      release();
      channel.close();
    };
  }

  it('locks it and takes over the edit it saves while locking', async () => {
    await fill(oldDb(), { meta: [owner('ana')] });
    const close = await openTab({ answers: true });
    expect(await db.records.toArray()).toEqual([row('last-edit', 1)]);
    expect(await stillThere()).toBe(false);
    close();
  });

  it('refuses to open while it does not answer, and works on the next try', async () => {
    await fill(oldDb(), { records: [row('a', 1)], meta: [owner('ana')] });
    const close = await openTab({ answers: false });
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(Error('busy')));
    await expect(db.meta.get('userId')).rejects.toThrow();
    expect(await oldDb().table('records').toArray()).toEqual([row('a', 1)]);
    close();
    vi.restoreAllMocks();
    await db.open();
    expect(await db.records.toArray()).toEqual([row('a', 1)]);
    expect(await stillThere()).toBe(false);
  });

  it.each([
    ['signing out leaves only the edits it did not send', false, [row('edited', 1), owner('ana')]],
    ['deleting the account leaves nothing', true, []],
  ])('%s, even if it sleeps and keeps its lock', async (_, accountDeleted, left) => {
    await fill(oldDb(), {
      records: [row('sent', 0), row('edited', 1)],
      meta: [owner('ana'), { key: 'lastSeq', value: 9 }],
      device: [{ key: 'pin', userId: 'ana' }],
      shortcut: [{ userId: 'ana' }],
      blobs: [document('consent')],
    });
    const close = await openTab({ answers: false });
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(Error('busy')));
    await leaveLegacyDb('ana', accountDeleted);
    expect(Object.values(await contents()).flat()).toEqual(left);
    close();
  });

  it('never fails a sign-out', async () => {
    vi.spyOn(Dexie, 'exists').mockRejectedValue(Error('broken'));
    await expect(leaveLegacyDb('ana')).resolves.toBeUndefined();
  });

  it('opens although the deletion of the emptied one still waits for that tab', async () => {
    const asleep = await new Promise<IDBDatabase>((resolve) => {
      indexedDB.open(OLD).onsuccess = (event) => resolve((event.target as IDBOpenDBRequest).result);
    });
    indexedDB.deleteDatabase(OLD);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const start = db.meta.count().catch(() => 'refused');
    await vi.advanceTimersByTimeAsync(3000);
    vi.useRealTimers();
    const rows = await start;
    asleep.close();
    expect(rows).toBe(0);
  });
});

describe('both databases are in use, because an older tab signed in again', () => {
  const start = () => db.close({ disableAutoOpen: false });

  it('adds its unsynced edits, and keeps those that would overwrite another one', async () => {
    await db.meta.put(owner('ana'));
    await db.records.bulkPut([row('clean', 0), row('both', 1, 'mine'), row('same', 1)]);
    start();
    await fill(oldDb(), {
      records: [row('clean', 1, 'theirs'), row('both', 1, 'theirs'), row('same', 1), row('x', 0)],
      meta: [owner('ana'), { key: 'lastSeq', value: 9 }],
      device: [{ key: 'pin', userId: 'ana' }],
      shortcut: [{ userId: 'ana' }],
    });
    expect(await db.records.toArray()).toEqual([
      row('both', 1, 'mine'),
      row('clean', 1, 'theirs'),
      row('same', 1),
    ]);
    // What waits may outlive a sign-out: no key stays with it, and no position that says the
    // records which are gone from here were already downloaded.
    expect(await contents()).toEqual({
      records: [row('both', 1, 'theirs')],
      meta: [owner('ana')],
      device: [],
      shortcut: [],
      blobs: [],
    });

    // Synced meanwhile: the waiting edit goes through the normal merge now.
    await db.records.put(row('both', 0, 'mine'));
    start();
    expect(await db.records.get('both')).toEqual(row('both', 1, 'theirs'));
    expect(await stillThere()).toBe(false);
  });

  it("never mixes accounts: somebody else's database waits whole, or goes if it is synced", async () => {
    await db.meta.put(owner('ana'));
    start();
    const his = {
      records: [row('a', 1), row('b', 0)],
      meta: [{ key: 'lastSeq', value: 9 }, owner('bogdan')],
      device: [{ key: 'pin', userId: 'bogdan' }],
      shortcut: [{ userId: 'bogdan' }],
      blobs: [document('his')],
    };
    await fill(oldDb(), his);
    expect(await db.records.count()).toBe(0);
    expect(await contents()).toEqual(his);
    start();
    await fill(oldDb(), { records: [row('a', 0)] });
    expect(await db.blobs.count()).toBe(0);
    expect(await stillThere()).toBe(false);
  });

  it('finishes a move that was interrupted between the documents', async () => {
    await db.meta.put(owner('ana'));
    await db.blobs.put(document('one'));
    start();
    await fill(oldDb(), { meta: [owner('ana')], blobs: [document('one'), document('two')] });
    expect(await db.blobs.toCollection().primaryKeys()).toEqual(['one', 'two']);
    expect(await stillThere()).toBe(false);
  });

  it('opens anyway when the old one is out of reach', async () => {
    await db.meta.put(owner('ana'));
    start();
    await fill(oldDb(), { records: [row('a', 1)], meta: [owner('ana')] });
    vi.spyOn(Dexie, 'exists').mockRejectedValueOnce(Error('busy'));
    expect((await db.meta.get('userId'))?.value).toBe('ana');
    expect(await stillThere()).toBe(true);
  });
});

it('leaves nothing of the old one behind even while a frozen tab holds back its deletion', async () => {
  await fill(oldDb(), {
    records: [row('a', 1)],
    meta: [owner('ana')],
    device: [{ key: 'pin', userId: 'ana' }],
    blobs: [document('consent')],
  });
  vi.spyOn(Dexie, 'delete').mockReturnValue(Dexie.Promise.reject(Error('blocked')));
  expect(await db.records.count()).toBe(1);
  vi.restoreAllMocks();
  expect(Object.values(await contents()).flat()).toEqual([]);
  // Signed out meanwhile: the next start must not bring anything back.
  for (const table of db.tables) await table.clear();
  db.close({ disableAutoOpen: false });
  expect(await db.meta.count()).toBe(0);
  expect(await stillThere()).toBe(false);
});

it('keeps the old database when the copy fails half way', async () => {
  await fill(oldDb(), { records: [row('a', 1)], meta: [owner('ana')] });
  const table = Dexie.prototype.table;
  vi.spyOn(Dexie.prototype, 'table').mockImplementation(function (this: Dexie, ...args) {
    const found = table.apply(this, args as [string]);
    if (args[0] === 'device' && this.name === db.name)
      vi.spyOn(found, 'bulkPut').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
    return found;
  });
  await expect(db.meta.get('userId')).rejects.toThrow();
  vi.restoreAllMocks();
  expect(await oldDb().table('records').toArray()).toEqual([row('a', 1)]);
  const plain = new LocalDb(db.name);
  expect(await plain.meta.count()).toBe(0);
  plain.close();
});
