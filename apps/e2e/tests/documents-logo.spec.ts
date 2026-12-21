import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  onboard,
  protocolNumber,
  more,
  openAccpiHeader,
} from '../fixtures/flow';

const MARKER = 'CONSIMTAMANT-CONFIDENTIAL-E2E';
const PDF = Buffer.from(`%PDF-1.4\n% ${MARKER}\n%%EOF\n`, 'latin1');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** Reads every cached blob row straight from IndexedDB, as an attacker with disk access would. */
function cachedBlobs(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ pinned: number; text: string }[]>((resolve, reject) => {
        const open = indexedDB.open('dosare-clienti');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const read = open.result.transaction('blobs').objectStore('blobs').getAll();
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            open.result.close();
            resolve(
              (read.result as { pinned: number; ciphertext: Uint8Array }[]).map((row) => ({
                pinned: row.pinned,
                text: new TextDecoder('latin1').decode(row.ciphertext),
              })),
            );
          };
        };
      }),
  );
}

test('encrypted dossier documents with offline pin, and an encrypted practice logo on the protocol', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'DC');

  await more(page, /^Documente/);
  await expect(page.getByText('Nu există documente atașate')).toBeVisible();
  await page.getByLabel('Încarcă document').setInputFiles({
    name: 'scan.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expect(page.getByText('scan.pdf')).toBeVisible();
  await more(page);
  await expect(button(page, 'Documente (1)')).toBeVisible();
  await button(page, 'Documente (1)').click();

  // Disallowed content is refused before encryption, whatever the extension claims.
  await page.getByLabel('Încarcă document').setInputFiles({
    name: 'evil.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'),
  });
  await expect(page.getByText(/Tipul fișierului nu este permis/)).toBeVisible();

  const rows = await cachedBlobs(page);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.text).not.toContain(MARKER);

  const download = page.waitForEvent('download', { timeout: 20000 });
  await button(page, 'Descarcă scan.pdf').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('scan.pdf');
  expect((await readFile(await file.path())).equals(PDF)).toBe(true);

  const pin = button(page, 'Păstrează disponibil offline: scan.pdf');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  expect((await cachedBlobs(page))[0]?.pinned).toBe(1);

  await button(page, 'Șterge scan.pdf').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Șterge', exact: true }).click();
  await expect(page.getByText('Nu există documente atașate')).toBeVisible();
  await expect.poll(async () => (await cachedBlobs(page)).length).toBe(0);

  // Practice logo: encrypted, pinned, shown on the protocol instead of the ACCPI emblem.
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  await expect(page.locator('.dc-accpi-logo')).toHaveCount(0);
  await page.getByRole('link', { name: 'Setări', exact: true }).click();
  await page
    .getByRole('link', { name: /^Profil/ })
    .first()
    .click();
  await page.getByLabel('Încarcă logo').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: PNG,
  });
  await expect(page.getByRole('img', { name: 'Previzualizare logo cabinet' })).toBeVisible();
  const logoRows = await cachedBlobs(page);
  expect(logoRows).toEqual([expect.objectContaining({ pinned: 1 })]);

  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await page.locator('a.dc-binder', { hasText: 'DC' }).click();
  await expect(page.getByRole('heading', { name: /Dosar .*DC/ })).toBeVisible();
  await page.getByRole('tab', { name: /Ședințe/ }).click();
  await page.getByRole('link', { name: /Protocol 0001/ }).click();
  await openAccpiHeader(page);
  await expect(page.locator('img.dc-accpi-logo')).toBeVisible();

  await page.getByRole('link', { name: 'Setări', exact: true }).click();
  await page
    .getByRole('link', { name: /^Profil/ })
    .first()
    .click();
  await button(page, 'Elimină logo').click();
  await expect(page.getByRole('img', { name: 'Previzualizare logo cabinet' })).toHaveCount(0);
  await expect.poll(async () => (await cachedBlobs(page)).length).toBe(0);
});
