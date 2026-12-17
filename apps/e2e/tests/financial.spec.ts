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
} from '../fixtures/flow';

/** Financiar lives under Rapoarte since Phase 4 (4-tab navigation). */
async function openFinancial(page: Page) {
  await page.getByRole('link', { name: 'Rapoarte', exact: true }).first().click();
  await page.getByRole('link', { name: 'Financiar', exact: true }).click();
  await expect(page).toHaveURL(/rapoarte\/financiar$/);
}

test('financial KPIs, payment without clinical revision, focus mode, UTF-8 BOM CSV and cascade deletion', async ({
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
  await page.getByRole('tab', { name: /Programări/ }).click();
  await button(page, '+ Programare').click();
  await button(page, 'Salvează').click();
  await expect(page.locator('.dc-dossier-appt-card')).toHaveCount(1);

  // Create 2 sessions (0001 finalized with private clinical text, 0002 saved in progress)
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  await q1(page).fill('Text clinic privat FN42');
  await button(page, 'Finalizează și deschide ședința următoare').click();
  await expect(protocolNumber(page)).toHaveValue('0002');
  await q1(page).fill('Observații ședința 2');
  await button(page, 'Salvează și închide').click();
  await expect(page.getByRole('tab', { name: 'Ședințe (2)' })).toBeVisible();

  // 2. On finalized protocol 0001: mark paid + Card, verify NO revision created, and Focus Mode hides payment bar
  await openProtocol(page, '0001');
  await button(page, 'Plătită').click();
  await field(page, 'Metodă plată').selectOption('card');
  await expect(page.getByRole('button', { name: /Versiuni anterioare/ })).toHaveCount(0);

  await button(page, 'Mod Focus').click();
  await expect(page.locator('.dc-protocol-payment')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.dc-protocol-payment')).toBeVisible();
  await synced(page);

  // 3. Navigate to Financiar: verify KPIs, quick-mark 0002 as paid, verify immediate update + reload persistence
  await openFinancial(page);

  await expect(page.locator('[data-kpi="paid"]')).toContainText('300 RON');
  await expect(page.locator('[data-kpi="unpaid"]')).toContainText('300 RON');
  await expect(page.locator('.dc-financial-method-row', { hasText: 'Card' })).toContainText(
    '300 RON',
  );

  const row2 = page.locator('tr.dc-financial-row', { hasText: 'Protocol 0002' });
  await row2.getByRole('button', { name: 'Marchează plătită' }).click();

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
  await button(page, 'Exportă CSV (luna selectată)').click();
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
  await expect(page.locator('.dc-payment-badge').first()).toContainText('Plătită');

  await page.getByRole('tab', { name: /Programări/ }).click();
  await expect(page.locator('.dc-dossier-appt-card')).toHaveCount(1);

  await button(page, 'Șterge dosarul').click();
  const deleteDialog = page.getByRole('dialog');
  await expect(deleteDialog).toBeVisible();

  const preDeleteCsv = page.waitForEvent('download');
  await button(page, 'Exportă CSV-ul financiar înainte').click();
  const preDeleteBytes = await readFile(await (await preDeleteCsv).path());
  expect(preDeleteBytes[0]).toBe(0xef);
  expect(preDeleteBytes[1]).toBe(0xbb);
  expect(preDeleteBytes[2]).toBe(0xbf);
  // Dialog stays open after CSV export
  await expect(deleteDialog).toBeVisible();

  await field(page, 'Tastează codul FN42 pentru a confirma').fill('FN42');
  await button(page, 'Șterge definitiv').click();
  await expect(page).toHaveURL(/biblioteca$/);

  // Verify appointment disappeared from Calendar and sessions disappeared from Financiar
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(page.locator('.dc-appt-card')).toHaveCount(0);

  await openFinancial(page);
  await expect(page.locator('tr.dc-financial-row')).toHaveCount(0);
  await expect(page.locator('[data-kpi="paid"]')).toContainText('0 RON');
});
