import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  field,
  onboard,
  openProtocol,
  protocolNumber,
  q1,
} from '../fixtures/flow';

async function applyScale(page: Page, scale: 'PHQ-9' | 'GAD-7' | 'Stres 1–10', answers: number[]) {
  await button(page, '+ Aplică scală').click();
  const sheet = page.getByRole('dialog');
  await sheet
    .getByRole('group', { name: 'Selectează scala' })
    .getByRole('button', { name: scale })
    .click();
  if (scale === 'Stres 1–10') {
    await sheet
      .locator('.dc-scale-stress-btn', { hasText: new RegExp('^' + answers[0] + '$') })
      .click();
  } else {
    const items = sheet.locator('.dc-scale-item');
    for (const [index, value] of answers.entries())
      await items.nth(index).locator('.dc-scale-option-btn').nth(value).click();
  }
  await button(page, 'Salvează evaluarea').click();
  await expect(sheet).toHaveCount(0);
}

async function pdfText(bytes: Buffer): Promise<string> {
  const task = getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await task.promise;
    const texts: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(''));
    }
    return texts.join(' ');
  } finally {
    await task.destroy();
  }
}

test('clinical scales with item 9 signal, supervision marks, library filter and anonymized case summary PDF', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'XX');
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();

  // Dossier #002 · SP with a 450 RON fee, one finalized and paid protocol.
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill('SP');
  await field(page, 'Tarif / ședință (RON)').fill('450');
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: /Dosar .*SP/ })).toBeVisible();
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  await q1(page).fill('Text clinic pentru supervizare');
  await button(page, 'Finalizează și deschide ședința următoare').click();
  await expect(protocolNumber(page)).toHaveValue('0002');
  await button(page, 'Salvează și închide').click();

  await openProtocol(page, '0001');
  await button(page, 'Plătită').click();
  await button(page, 'Marchează ședința pentru supervizare').click();
  await expect(button(page, 'Scoate ședința din supervizare')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: /Versiuni anterioare/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Înapoi la dosar' }).click();
  await page.getByRole('tab', { name: /Ședințe/ }).click();
  await expect(page.getByText('De discutat în supervizare')).toBeVisible();

  // PHQ-9 with item 9 > 0 lights the clinical signal on the result and the dossier header.
  await page.getByRole('tab', { name: /Scale & Evoluție/ }).click();
  await applyScale(page, 'PHQ-9', [1, 1, 1, 1, 1, 1, 1, 1, 2]);
  await expect(page.locator('.dc-dossier-header')).toContainText(
    'Alertă clinică — PHQ-9 item 9 pozitiv',
  );
  await expect(page.locator('.dc-scale-risk-badge').first()).toBeVisible();
  await applyScale(page, 'GAD-7', [1, 1, 1, 1, 1, 1, 1]);
  await applyScale(page, 'Stres 1–10', [7]);
  await expect(page.getByRole('tab', { name: 'Scale & Evoluție (3)' })).toBeVisible();
  await expect(page.locator('svg.dc-chart-svg')).toBeVisible();

  // Dossier supervision mark + library filter.
  await button(page, 'Marchează dosarul pentru supervizare').click();
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  const library = page.locator('.dc-library-master');
  await expect(library.getByText('XX', { exact: true })).toBeVisible();
  await library.getByRole('button', { name: 'În supervizare' }).click();
  await expect(library.getByText('XX', { exact: true })).toHaveCount(0);
  await library.getByText('SP', { exact: true }).click();

  // Case summary PDF: plan, protocols and scales; no fee or payment data.
  await button(page, 'Rezumat de caz PDF').click();
  await page.getByRole('checkbox', { name: /nu conțin nume/ }).check();
  const download = page.waitForEvent('download', { timeout: 20000 });
  await button(page, 'Generează PDF supervizare').click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Rezumat-supervizare-002-SP.pdf');
  const bytes = await readFile(await file.path());
  expect(bytes.toString('ascii', 0, 5)).toBe('%PDF-');
  const text = await pdfText(bytes);
  for (const expected of [
    'Rezumat de caz pentru supervizare',
    'Text clinic pentru supervizare',
    'PHQ-9',
    'GAD-7',
    'Marcat pentru supervizare',
  ])
    expect(text).toContain(expected);
  for (const forbidden of ['450', 'RON', 'Plătită', 'Card', 'Cash'])
    expect(text).not.toContain(forbidden);
});
