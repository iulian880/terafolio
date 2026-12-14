import { test, expect } from '../fixtures/csp';
import { button, createClient, field, onboard, protocolNumber, q1, synced } from '../fixtures/flow';

test('Ctrl+K finds dossiers and protocols and clears clinical content on lock', async ({
  page,
}) => {
  await onboard(page);
  const code = 'QZ89';
  const reason = 'ReperIndividual731';
  const observation = 'ParagrafConfidențial962';
  const markers = [code, reason, observation];
  await createClient(page, code);
  await field(page, 'Motivul prezentării').fill(reason);
  await button(page, '+ Ședință nouă').click();
  await q1(page).fill(observation);
  await synced(page);
  async function command(query: string, result: RegExp) {
    await page.keyboard.press('Control+k');
    const search = page.getByRole('combobox', { name: 'Căutare rapidă' });
    await search.fill(query);
    await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toContainText(
      result,
    );
    await search.press('Enter');
  }
  await command(code, /#001 · QZ89/);
  await expect(field(page, 'Motivul prezentării')).toHaveValue(reason);
  await command('0001', /Protocol 0001/);
  await expect(protocolNumber(page)).toHaveText('0001');
  await expect(q1(page)).toHaveValue(observation);
  const checks = await page.evaluate(async (markers) => {
    const clean = (text: string) => markers.every((marker) => !text.includes(marker));
    const open = indexedDB.open('dosare-clienti');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      const stores = Array.from(db.objectStoreNames);
      const read = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const rows = await Promise.all(
        stores.map((name) => {
          const store = db.transaction(name).objectStore(name);
          return Promise.all([read(store.getAllKeys()), read(store.getAll())]);
        }),
      );
      return {
        url: clean(decodeURIComponent(location.href)),
        storage: clean(JSON.stringify(localStorage)),
        database: clean(JSON.stringify(rows)),
        persisted: (rows[stores.indexOf('records')]?.[1].length ?? 0) >= 2,
      };
    } finally {
      db.close();
    }
  }, markers);
  expect(checks).toEqual({ url: true, storage: true, database: true, persisted: true });
  await command('Blochează acum', /Blochează acum/);
  await expect(page.getByRole('heading', { name: 'Seif blocat' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(
    await page.evaluate((markers) => {
      const values = Array.from(
        document.querySelectorAll('input,textarea'),
        (el) => (el as HTMLInputElement).value,
      );
      return markers.some((marker) =>
        [document.documentElement.outerHTML, ...values].some((value) => value.includes(marker)),
      );
    }, markers),
  ).toBe(false);
});
