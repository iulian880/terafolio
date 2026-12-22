import { test, expect } from '../fixtures/csp';
import { button, field, onboard, protocolNumber, q1, synced, more } from '../fixtures/flow';

test('Ctrl+K finds dossiers, protocols and appointments and clears clinical content on lock', async ({
  page,
}) => {
  await onboard(page);
  const code = 'QZ89';
  const fee = '48731';
  const reason = 'ReperIndividual731';
  const observation = 'ParagrafConfidențial962';
  const appointmentNote = 'Notă secretă paletă';
  const appointmentTime = '14:35';
  const dream = 'A visat un tren albăstrui.';
  const markers = [code, fee, reason, observation, appointmentNote, appointmentTime, dream];

  // Create dossier with synthetic fee and reason
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill(code);
  await field(page, 'Tarif / ședință (RON)').fill(fee);
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: new RegExp('Dosar .*' + code) })).toBeVisible();
  await more(page, 'Date generale');
  await field(page, 'Motivul prezentării').fill(reason);

  // Create appointment with distinct time and clinical note
  await more(page, /Programări/);
  await button(page, '+ Programare').click();
  await field(page, 'Ora de început').fill(appointmentTime);
  await field(page, 'Notițe programare').fill(appointmentNote);
  await button(page, 'Salvează').click();
  await expect(page.locator('.dc-dossier-appt-card')).toHaveCount(1);

  // Create protocol with distinct clinical observation
  await button(page, '+ Ședință nouă').click();
  await q1(page).fill(observation);
  const conclusion = page.getByLabel(/^5\. Cu ce rămân/);
  await conclusion.fill(
    'Am urmărit respirația și somnul din ultima săptămână. '.repeat(40) + dream,
  );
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
  await more(page, 'Date generale');
  await expect(field(page, 'Motivul prezentării')).toHaveValue(reason);

  await command('0001', /Protocol 0001/);
  await expect(protocolNumber(page)).toHaveValue('0001');
  await expect(q1(page)).toHaveValue(observation);

  // A word deep in an answer opens the protocol right there, on a phone too
  await command('calendar', /Calendar/);
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
  await command('tren albastrui', /A visat un tren albăstrui/);
  const found = page.locator('.dc-autogrow-mirror mark');
  await expect(found).toHaveText('tren albăstrui');
  await expect(found).toBeInViewport({ ratio: 1 });
  await expect(conclusion).not.toBeFocused();
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(/tren|visat/);

  // Ctrl+K finds the appointment by time and navigates to /calendar via location.state with zero query params in URL
  await command(appointmentTime, /14:35 · #001 · QZ89/);
  await expect(page.getByRole('heading', { name: 'Modifică programarea' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/calendar');
  expect(new URL(page.url()).search).toBe('');
  await expect(field(page, 'Notițe programare')).toHaveValue(appointmentNote);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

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
        persisted: (rows[stores.indexOf('records')]?.[1].length ?? 0) >= 3,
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
