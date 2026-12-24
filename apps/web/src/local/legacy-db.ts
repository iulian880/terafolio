import Dexie from 'dexie';
import { lockOlderTabs } from '../lock/broadcast';

// Until 2026-12-24 this browser's database had another name (docs/redenumire-terafolio.md).
const OLD_NAME = 'dosare-clienti';
/** Held by every unlocked tab that still runs a version from before that date. */
const OLD_LOCK = 'dc-replica';
const WAIT_MS = 3000;
/** Everything except the document cache. Unsynced edits and the PIN exist nowhere else. */
const TABLES = ['records', 'meta', 'device', 'shortcut'];

type StoredRecord = { id: string; dirty: 0 | 1; env: { iv: string } | null };

/** A frozen tab can keep a request on the old database waiting for as long as it stays open. */
async function within<T>(work: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error('legacy_db_busy')), WAIT_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

const has = (db: Dexie, name: string) => db.tables.some((table) => table.name === name);
const ownerOf = async (db: Dexie): Promise<unknown> =>
  (await db.table('meta').get('userId'))?.value;

/**
 * Runs before the first query of every start: moves what the old database holds into `db`, then
 * deletes the old one. If it cannot, the app reports unavailable storage instead of opening empty,
 * as if nobody had ever signed in here.
 */
export async function adoptLegacyDb(db: Dexie): Promise<void> {
  try {
    if (!(await within(Dexie.exists(OLD_NAME)))) return;
    lockOlderTabs();
    const locks = globalThis.navigator?.locks;
    if (locks)
      await locks.request(OLD_LOCK, { signal: AbortSignal.timeout(WAIT_MS) }, () => move(db));
    else await move(db);
  } catch (error) {
    // The new database is already in use, so nothing looks lost: try again at the next start.
    if (await ownerOf(db)) return;
    throw error;
  }
}

async function move(db: Dexie): Promise<void> {
  // Without a schema of its own: opened as it is, not upgraded first.
  const old = new Dexie(OLD_NAME);
  // Written to disk for good before the old copy goes.
  const fresh = new Dexie(db.name, { chromeTransactionDurability: 'strict' });
  try {
    await within(old.open());
    await fresh.open();
    if (has(old, 'meta')) {
      if (!(await moveRows(old, fresh))) return;
      if ((await ownerOf(old)) === (await ownerOf(fresh))) await moveDocuments(old, db);
      // A frozen tab can hold back the deletion below, and a sign-out before that must be complete.
      await old.transaction('rw', old.tables, async () => {
        for (const table of old.tables) await table.clear();
      });
    }
  } catch (error) {
    // Another tab finished the move while this one was waiting.
    if (error instanceof Dexie.NoSuchDatabaseError) return;
    throw error;
  } finally {
    old.close();
    fresh.close();
  }
  await deleteLegacyDb();
}

/** For an account that no longer exists, whose edits have nowhere to go. */
export async function deleteLegacyDb(): Promise<void> {
  await within(Dexie.delete(OLD_NAME)).catch(() => {});
}

/** Returns false while the old database still has unsynced edits that cannot be moved yet. */
async function moveRows(old: Dexie, fresh: Dexie): Promise<boolean> {
  const names = TABLES.filter((name) => has(old, name));
  const rows = new Map<string, unknown[]>();
  await old.transaction('r', names, async () => {
    for (const name of names) rows.set(name, await old.table(name).toArray());
  });
  const oldOwner = await ownerOf(old);
  const records = (rows.get('records') ?? []) as StoredRecord[];
  const unsynced = records.filter((record) => record.dirty);
  const waiting = await fresh.transaction('rw', TABLES, async () => {
    const owner = await ownerOf(fresh);
    if (!owner) {
      for (const [name, content] of rows) {
        await fresh.table(name).bulkPut(content);
        if ((await fresh.table(name).count()) < content.length) throw Error('legacy_db_copy');
      }
      return [];
    }
    // An older tab signed in again after the move. Into another account: all of it waits, or none.
    if (owner !== oldOwner) return unsynced.length ? undefined : [];
    // What it did not sync goes through the usual merge, except where this database has an
    // unsynced edit of its own: that one goes first.
    const blocked: StoredRecord[] = [];
    for (const record of unsynced) {
      const own: StoredRecord | undefined = await fresh.table('records').get(record.id);
      if (!own?.dirty) await fresh.table('records').put(record);
      else if (own.env?.iv !== record.env?.iv) blocked.push(record);
    }
    return blocked;
  });
  if (!waiting) return false;
  // No moved edit may come back from here later, nor a key after a sign-out. Without the sync
  // position, whoever opens the edits that still wait downloads the other records again.
  await old.transaction('rw', names, async () => {
    for (const name of names) await old.table(name).clear();
    await old.table('records').bulkPut(waiting);
    if (oldOwner) await old.table('meta').put({ key: 'userId', value: oldOwner });
  });
  return waiting.length === 0;
}

/** Copies of what the server has: worth moving, not worth failing for. */
async function moveDocuments(old: Dexie, db: Dexie): Promise<void> {
  if (!has(old, 'blobs')) return;
  try {
    const moved = new Set(await db.table('blobs').toCollection().primaryKeys());
    for (const id of await old.table('blobs').toCollection().primaryKeys())
      if (!moved.has(id)) await db.table('blobs').put(await old.table('blobs').get(id));
  } catch {
    // Most likely no room for both copies. They are downloaded again when opened.
  }
}
