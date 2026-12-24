import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  button,
  field,
  onboard,
  openProtocol,
  protocolNumber,
  q1,
  submit,
  synced,
  more,
  finishSession,
  protocolTool,
} from '../fixtures/flow';

/** Încasări is the second page of Rapoarte. */
async function openFinancial(page: Page) {
  await page.getByRole('link', { name: 'Rapoarte', exact: true }).first().click();
  await page.getByRole('link', { name: 'Încasări', exact: true }).click();
  await expect(page).toHaveURL(/rapoarte\/financiar$/);
}

async function receiptPreview(page: Page, name: string) {
  if (!process.env.TERAFOLIO_CP_PREVIEW) return;
  await page.waitForTimeout(300);
  await page.screenshot({
    path: '../../.data/cp-receipt-' + name + '-' + test.info().project.name + '.png',
  });
}

test('a cash payment gets a numbered receipt that can be printed and cancelled', async ({
  page,
}) => {
  await onboard(page);
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill('RC1');
  await field(page, 'Tarif / ședință (RON)').fill('250');
  await button(page, 'Creează dosarul').click();
  await button(page, '+ Ședință nouă').click();
  await q1(page).fill('Text privat');
  await finishSession(page);
  await synced(page);
  await openFinancial(page);
  const row = page.locator('tr.tf-financial-row');
  await row.getByRole('button', { name: /^Încasează/ }).click();
  await row.getByRole('button', { name: 'Cash', exact: true }).click();
  await row.getByRole('button', { name: /^Chitanță/ }).click();
  // The practice has to be on the receipt, so it is asked for once.
  await expect(button(page, 'Emite chitanța')).toBeDisabled();
  await field(page, 'Denumirea cabinetului').fill('Cabinet Individual de Psihologie Pop');
  await field(page, 'CIF').fill('12345678');
  await field(page, 'Adresa cabinetului').fill('Str. Lalelelor nr. 3, Cluj-Napoca');
  await field(page, 'Primit de la').fill('Ștefania Exemplu');
  await receiptPreview(page, 'new');
  await button(page, 'Emite chitanța').click();
  await expect(page.getByRole('heading', { name: 'Chitanța TF 0001' })).toBeVisible();
  await receiptPreview(page, 'issued');
  // A phone may offer its share sheet instead of a file.
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
  const pdf = page.waitForEvent('download');
  await button(page, 'Descarcă PDF').click();
  const file = await pdf;
  expect(file.suggestedFilename()).toBe('Chitanta-TF-0001.pdf');
  const bytes = await readFile(await file.path());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  if (process.env.TERAFOLIO_CP_PREVIEW) await file.saveAs('../../.data/cp-receipt.pdf');
  await button(page, 'Anulează chitanța').click();
  await button(page, 'Confirmă anularea').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Închide', exact: true }).click();
  const register = page.getByRole('region', { name: 'Chitanțe' });
  await expect(register.getByRole('button', { name: /TF 0001/ })).toContainText('Anulată');
  await row.getByRole('button', { name: /^Chitanță/ }).click();
  await field(page, 'Primit de la').fill('Ștefania Exemplu');
  await button(page, 'Emite chitanța').click();
  await expect(page.getByRole('heading', { name: 'Chitanța TF 0002' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Închide', exact: true }).click();
  await synced(page);
  await receiptPreview(page, 'list');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(1);
});

test('payments: totals, two-tap collection, no clinical revision, UTF-8 BOM CSV and cascade deletion', async ({
  page,
}) => {
  await onboard(page);

  // 1. Create dossier #001 · FN42 with fee 300 RON
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill('FN42');
  await field(page, 'Tarif / ședință (RON)').fill('300');
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: /Dosar .*#001 · FN42/ })).toBeVisible();

  // Add an appointment today from the dossier's Programări tab
  await more(page, /Programări/);
  await button(page, '+ Programare').click();
  await button(page, 'Salvează').click();
  await expect(page.locator('.tf-dossier-appt-card')).toHaveCount(1);

  // Create 2 finalized sessions, neither paid yet
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  await q1(page).fill('Text clinic privat FN42');
  await finishSession(page);
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('0002');
  await q1(page).fill('Observații ședința 2');
  await finishSession(page);
  await expect(page.getByRole('tab', { name: 'Ședințe (2)' })).toBeVisible();

  // 2. On finalized protocol 0001: mark paid + Card, verify NO revision created, and full screen hides the payment
  await openProtocol(page, '0001');
  await button(page, 'Plătită').click();
  await field(page, 'Metodă plată').selectOption('card');
  const menu = await protocolTool(page);
  await expect(menu.getByRole('button', { name: /Versiuni anterioare/ })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Ecran complet' }).click();
  await expect(page.locator('.tf-protocol-payment')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.tf-protocol-payment')).toBeVisible();
  await synced(page);

  // 3. Încasări: verify KPIs, collect 0002 in two taps, verify immediate update + reload persistence
  await openFinancial(page);

  await expect(page.locator('[data-kpi="paid"]')).toContainText('300 RON');
  await expect(page.locator('[data-kpi="unpaid"]')).toContainText('300 RON');
  await expect(page.locator('.tf-financial-method-row', { hasText: 'Card' })).toContainText(
    '300 RON',
  );

  const row2 = page.locator('tr.tf-financial-row', { hasText: 'Protocol 0002' });
  await row2.getByRole('button', { name: /^Încasează/ }).click();
  await row2.getByRole('button', { name: 'Cash', exact: true }).click();

  await expect(page.locator('[data-kpi="paid"]')).toContainText('600 RON');
  await expect(page.locator('[data-kpi="unpaid"]')).toContainText('0 RON');

  await synced(page);
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await openFinancial(page);
  await expect(page.locator('[data-kpi="paid"]')).toContainText('600 RON');
  await expect(page.locator('[data-kpi="unpaid"]')).toContainText('0 RON');

  // 4. Export accounting CSV and verify real bytes (UTF-8 BOM, ; separator, header, anonymized)
  const csvDownload = page.waitForEvent('download');
  await button(page, 'Exportă luna (CSV)').click();
  const csvBytes = await readFile(await (await csvDownload).path());
  expect(csvBytes[0]).toBe(0xef);
  expect(csvBytes[1]).toBe(0xbb);
  expect(csvBytes[2]).toBe(0xbf);
  const csvText = csvBytes.subarray(3).toString('utf8');
  const csvLines = csvText.trim().split(/\r?\n/);
  expect(csvLines[0]).toBe('Data;Dosar;Sumă (RON);Status;Metodă');
  expect(csvText).toContain('#001');
  expect(csvText).not.toContain('FN42');
  expect(csvText).not.toContain('Text clinic privat FN42');

  // 5. Open dossier #001 · FN42 -> Ședințe (payment badge) -> Programări (appointment) -> Delete with pre-export CSV
  await page.getByRole('link', { name: '#001 · FN42' }).first().click();
  await expect(page.getByRole('heading', { name: /Dosar .*#001 · FN42/ })).toBeVisible();

  await page.getByRole('tab', { name: /Ședințe/ }).click();
  await expect(page.locator('.tf-payment-badge').first()).toContainText('Plătită');

  await more(page, /Programări/);
  await expect(page.locator('.tf-dossier-appt-card')).toHaveCount(1);

  await more(page, 'Șterge dosarul');
  const deleteDialog = page.getByRole('dialog');
  await expect(deleteDialog).toBeVisible();

  const preDeleteCsv = page.waitForEvent('download');
  await button(page, 'Exportă înainte încasările (CSV)').click();
  const preDeleteBytes = await readFile(await (await preDeleteCsv).path());
  expect(preDeleteBytes[0]).toBe(0xef);
  expect(preDeleteBytes[1]).toBe(0xbb);
  expect(preDeleteBytes[2]).toBe(0xbf);
  // Dialog stays open after CSV export
  await expect(deleteDialog).toBeVisible();

  await field(page, 'Tastează codul FN42 pentru a confirma').fill('FN42');
  await button(page, 'Șterge definitiv').click();
  await expect(page).toHaveURL(/biblioteca$/);

  // Verify appointment disappeared from Calendar and sessions disappeared from Încasări
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page.locator('.tf-appt-card')).toHaveCount(0);

  await openFinancial(page);
  await expect(page.locator('tr.tf-financial-row')).toHaveCount(0);
  await expect(page.locator('[data-kpi="paid"]')).toContainText('0 RON');
});
