import Dexie from 'dexie';
import { lockOlderTabs } from '../lock/broadcast';

// Until 2026-12-24 this browser's database had another name (docs/redenumire-terafolio.md).
const OLD_NAME = 'dosare-clienti';
/** Held by every unlocked tab that still runs a version from before that date. */
const OLD_LOCK = 'dc-replica';
const WAIT_MS = 3000;
const BUSY = 'legacy_db_busy';
/** Everything except the document cache. Unsynced edits and the PIN exist nowhere else. */
const TABLES = ['records', 'meta', 'device', 'shortcut'];

type StoredRecord = { id: string; dirty: 0 | 1; env: { iv: string } | null };

/** A frozen tab can keep a request on the old database waiting for as long as it stays open. */
async function within<T>(work: PromiseLike<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error(BUSY)), WAIT_MS);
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

/** Runs `work` if there is an old database, once the tabs that still use it have saved and locked. */
async function withOldDb(work: () => Promise<void>): Promise<void> {
  const found = await within(Dexie.exists(OLD_NAME)).catch((error: Error) => {
    // Its deletion still waits for a frozen tab. That is asked for only when nothing is left in it.
    if (error.message === BUSY) return false;
    throw error;
  });
  if (!found) return;
  lockOlderTabs();
  const locks = globalThis.navigator?.locks;
  if (locks) await locks.request(OLD_LOCK, { signal: AbortSignal.timeout(WAIT_MS) }, work);
  else await work();
}

/**
 * Runs before the first query of every start: moves what the old database holds into `db`, then
 * deletes the old one. If it cannot, the app reports unavailable storage instead of opening empty,
 * as if nobody had ever signed in here.
 */
export async function adoptLegacyDb(db: Dexie): Promise<void> {
  try {
    await withOldDb(() => move(db));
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
  await deleteOldDb();
}

const deleteOldDb = () => within(Dexie.delete(OLD_NAME)).catch(() => {});

/**
 * `owner` leaves this browser. A tab with an older version may have signed in again after the move,
 * and the next start would bring its copy back. Edits it did not sync wait for the next sign-in,
 * without any key, unless the account no longer exists. Another account's copy stays as it is.
 */
export async function leaveLegacyDb(owner: unknown, accountDeleted = false): Promise<void> {
  const leave = async (remove = true) => {
    const old = new Dexie(OLD_NAME);
    try {
      await within(old.open());
      // Read and emptied in one step, so that nothing is saved in between.
      const waits =
        has(old, 'meta') &&
        (await old.transaction('rw', old.tables, async () => {
          const oldOwner = await ownerOf(old);
          if (owner && oldOwner && oldOwner !== owner) return true;
          // A deletion can be announced when nobody is signed in here any more. Whose edits these
          // are is not certain then, so they stay.
          const records: StoredRecord[] =
            accountDeleted && owner ? [] : await old.table('records').toArray();
          const unsynced = records.filter((record) => record.dirty);
          await keepOnly(unsynced, old, unsynced.length ? oldOwner : undefined);
          return unsynced.length > 0;
        }));
      if (waits || !remove) return;
    } finally {
      old.close();
    }
    // Not worth waiting for: nothing is left in it.
    void deleteOldDb();
  };
  // A frozen tab keeps its lock for as long as it stays open, but it saves nothing meanwhile: the
  // PIN and the keys go without waiting for it.
  const leaveInTime = () => within(leave());
  // After a deletion the window may be closed at any moment: emptied at once, then again in its turn.
  if (accountDeleted && owner) await within(leave(false)).catch(() => {});
  await withOldDb(leaveInTime)
    .catch(leaveInTime)
    .catch(() => {});
}

/**
 * No moved edit may come back from here later, nor a key after a sign-out. Without the sync
 * position, whoever opens the edits that still wait downloads the other records again.
 */
async function keepOnly(
  waiting: StoredRecord[],
  old: Dexie,
  owner: unknown,
  names = old.tables.map((table) => table.name),
): Promise<void> {
  await old.transaction('rw', names, async () => {
    for (const name of names) await old.table(name).clear();
    await old.table('records').bulkPut(waiting);
    if (owner) await old.table('meta').put({ key: 'userId', value: owner });
  });
}

/** Returns false while the old database still has unsynced edits that cannot be moved yet. */
async function moveRows(old: Dexie, fresh: Dexie): Promise<boolean> {
  const names = TABLES.filter((name) => has(old, name));
  const rows = new Map<string, unknown[]>();
  await old.transaction('r', names, async () => {
    // Safari reads a row as null when it can no longer decrypt the key in it. Without that row the
    // app asks for the password, as it did before.
    for (const name of names) rows.set(name, (await old.table(name).toArray()).filter(Boolean));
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
  await keepOnly(waiting, old, oldOwner, names);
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
