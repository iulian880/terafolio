import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import { button, createClient, field, onboard, protocolNumber, q1, synced } from '../fixtures/flow';

const CODE = 'BK42';
const MARKER = 'BACKUP-CONFIDENTIAL-E2E';
const NOTE = 'Notă clinică pentru backup';
const PDF = Buffer.from(`%PDF-1.4\n% ${MARKER}\n%%EOF\n`, 'latin1');
const BACKUP_PASSWORD = 'parola-backup-e2e-42';

async function backupSettings(page: Page) {
  await page.getByRole('link', { name: 'Setări', exact: true }).click();
  await page
    .getByRole('link', { name: /^Backup/ })
    .first()
    .click();
  await expect(page).toHaveURL(/setari\/backup$/);
  await expect(page.getByRole('heading', { name: 'Importă backup' })).toBeVisible();
}

async function openDossier(page: Page) {
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await page.locator('a.dc-binder', { hasText: CODE }).click();
  await expect(page.getByRole('heading', { name: new RegExp('Dosar .*' + CODE) })).toBeVisible();
}

test('an encrypted backup restores a deleted dossier with its protocol and document', async ({
  page,
}) => {
  test.setTimeout(150000);
  await onboard(page);
  await createClient(page, CODE);

  await page.getByRole('tab', { name: /^Documente/ }).click();
  await page.getByLabel('Încarcă document').setInputFiles({
    name: 'scan.pdf',
    mimeType: 'application/pdf',
    buffer: PDF,
  });
  await expect(page.getByRole('tab', { name: 'Documente (1)' })).toBeVisible();
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveText('0001');
  await q1(page).fill(NOTE);
  await synced(page);

  // Export: the downloaded file is ciphertext only.
  await backupSettings(page);
  await field(page, 'Parola de backup').fill(BACKUP_PASSWORD);
  await field(page, 'Confirmă parola de backup').fill(BACKUP_PASSWORD);
  const download = page.waitForEvent('download', { timeout: 30000 });
  await button(page, 'Exportă backup').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^Backup-dosare-clienti-\d{4}-\d{2}-\d{2}\.json$/);
  const backupPath = await file.path();
  const text = await readFile(backupPath, 'utf8');
  for (const secret of [CODE, MARKER, NOTE, 'scan.pdf']) expect(text).not.toContain(secret);
  await expect(page.getByText(/^Ultimul backup:/)).toBeVisible();

  await openDossier(page);
  await button(page, 'Șterge dosarul').click();
  await field(page, `Tastează codul ${CODE} pentru a confirma`).fill(CODE);
  await button(page, 'Șterge definitiv').click();
  await expect(page).toHaveURL(/biblioteca$/);
  await expect(page.locator('a.dc-binder', { hasText: CODE })).toHaveCount(0);

  await backupSettings(page);
  await page.getByLabel('Alege fișierul de backup', { exact: true }).setInputFiles(backupPath);
  await expect(page.getByText('Niciun fișier ales.')).toHaveCount(0);
  await field(page, 'Parola backup-ului').fill('parola-gresita-e2e');
  await button(page, 'Importă backup').click();
  await expect(page.getByText('Parolă de backup greșită sau fișier deteriorat.')).toBeVisible({
    timeout: 30000,
  });

  await field(page, 'Parola backup-ului').fill(BACKUP_PASSWORD);
  await expect(page.getByLabel('Adaugă doar ce lipsește')).toBeChecked();
  await button(page, 'Importă backup').click();
  await expect(page.getByText(/^Backup importat:/)).toBeVisible({ timeout: 30000 });

  await openDossier(page);
  await page.getByRole('tab', { name: 'Documente (1)' }).click();
  const restored = page.waitForEvent('download', { timeout: 20000 });
  await button(page, 'Descarcă scan.pdf').click();
  expect((await readFile(await (await restored).path())).equals(PDF)).toBe(true);
  await page.getByRole('tab', { name: /Ședințe/ }).click();
  // A protocol restored after deletion gets a fresh official number (the old allocation may
  // already belong to another session); its content is intact.
  await page.getByRole('link', { name: /Protocol \d{4}/ }).click();
  await expect(q1(page)).toHaveValue(NOTE);
});
