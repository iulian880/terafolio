import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  field,
  onboard,
  optionalAccount,
  submit,
  synced,
} from '../fixtures/flow';

/** Gives this browser's storage the names used before 2026-12-24, with nothing else changed. */
async function backToOldNames(page: Page) {
  await page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const from = await done(indexedDB.open('terafolio'));
    const names = Array.from(from.objectStoreNames);
    const read = from.transaction(names);
    const stores = names.map((name) => {
      const store = read.objectStore(name);
      const indexes = Array.from(store.indexNames, (i) => [i, store.index(i).keyPath] as const);
      return { name, keyPath: store.keyPath, indexes, rows: store.getAll() };
    });
    await new Promise((resolve) => (read.oncomplete = resolve));
    const open = indexedDB.open('dosare-clienti', from.version);
    open.onupgradeneeded = () => {
      for (const { name, keyPath, indexes, rows } of stores) {
        const store = open.result.createObjectStore(name, { keyPath });
        for (const [index, path] of indexes) store.createIndex(index, path);
        for (const row of rows.result) store.put(row);
      }
    };
    (await done(open)).close();
    from.close();
    await done(indexedDB.deleteDatabase('terafolio'));
    for (const [now, before] of [
      ['terafolio-a-avut-cont', 'dc-a-avut-cont'],
      ['terafolio.library.view', 'dc.library.view'],
    ] as const) {
      const value = localStorage.getItem(now);
      if (value !== null) localStorage.setItem(before, value);
      localStorage.removeItem(now);
    }
  });
  const [session] = (await page.context().cookies()).filter((c) => c.name.endsWith('_session'));
  if (!session) throw Error('Missing session');
  await page.context().clearCookies();
  await page.context().addCookies([{ ...session, name: '__Host-dc_session' }]);
}

test('a browser last used before the rename keeps its session, PIN, settings and unsynced work', async ({
  page,
  context,
  csp,
}) => {
  await onboard(page);
  await createClient(page, 'RN01');
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await button(page, 'Listă').click();
  await synced(page);
  await context.setOffline(true);
  await createClient(page, 'RN02');
  await expect(
    page.getByRole('button', { name: 'Offline · 1 modificare în așteptare' }).first(),
  ).toBeAttached();
  await page.close();
  await context.setOffline(false);

  const next = await context.newPage();
  // Same origin, without the app running.
  await next.goto('/robots.txt');
  await backToOldNames(next);
  // Only from here on: WebKit itself puts an inline style on the page it makes for a text file.
  await csp(next);

  await next.goto('/');
  await field(next, 'PIN de deblocare').fill('124678');
  await submit(next);
  await next.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await expect(button(next, 'Listă')).toHaveAttribute('aria-pressed', 'true');
  await expect(next.getByRole('link', { name: 'RN01' })).toBeVisible();
  await next.getByRole('link', { name: 'RN02' }).click();
  // The number comes from the server: the edit was synced, in the session kept from before.
  await expect(next.getByRole('heading', { name: 'Dosar #002 · RN02' })).toBeVisible();
  await synced(next);

  expect(
    await next.evaluate(async () => ({
      databases: (await indexedDB.databases()).map((db) => db.name),
      settings: Object.keys(localStorage).filter((key) => /^(dc[.-]|terafolio[.-])/.test(key)),
    })),
  ).toEqual({
    databases: ['terafolio'],
    settings: expect.arrayContaining(['terafolio-a-avut-cont', 'terafolio.library.view']),
  });
  expect(await next.evaluate(() => localStorage.getItem('dc.library.view'))).toBeNull();
});

test('a device that opens by itself still does after the rename', async ({
  page,
  context,
  csp,
}) => {
  await optionalAccount(page, true);
  await createClient(page, 'RN03');
  await synced(page);
  await page.close();

  const next = await context.newPage();
  await next.goto('/robots.txt');
  await backToOldNames(next);
  await csp(next);

  // The key of this device cannot be exported, only moved: without it the vault stays locked.
  await next.goto('/');
  await expect(next.locator('.day-recent strong')).toHaveText('RN03');
  expect((await context.cookies()).map((cookie) => cookie.name)).toEqual([
    '__Host-terafolio_session',
  ]);
});
