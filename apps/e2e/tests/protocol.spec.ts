import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  onboard,
  openProtocol,
  protocolNumber,
  q1,
  synced,
} from '../fixtures/flow';

test('ACCPI finalization, number reuse, focus, revision and multipage Romanian PDF', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'HV72');
  const start = button(page, '+ Ședință nouă');
  await start.click();
  const number = protocolNumber(page);
  await expect(number).toHaveText('0001');
  await button(page, 'Mod Focus').click();
  await expect(button(page, 'Ieși din Mod Focus')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Mod Focus')).toBeVisible();
  const sample = 'Știință și încredere în răspunsul propriu.';
  const answers = [
    'Inițial',
    'Reflecție',
    'Acțiune',
    'Sprijin',
    sample.repeat(120) + ' Finalul documentului',
  ];
  const boxes = page.getByRole('article').locator('textarea');
  await expect(boxes).toHaveCount(5);
  for (const [index, text] of answers.entries()) await boxes.nth(index).fill(text);
  await button(page, 'Finalizează și deschide ședința următoare').click();
  await expect(number).toHaveText('0002');
  const original = page.url();
  await synced(page);
  const close = button(page, 'Salvează și închide');
  await close.click();
  await expect(page.getByRole('tab', { name: 'Ședințe (1)' })).toBeVisible();
  await start.click();
  await expect(number).toHaveText('0002');
  expect(page.url()).not.toBe(original);
  await close.click();
  await openProtocol(page, '0001');
  for (const [index, text] of answers.entries()) await expect(boxes.nth(index)).toHaveValue(text);
  await q1(page).fill('Revizuit');
  await boxes.nth(1).fill('Actualizat');
  await button(page, 'Versiuni anterioare (1)').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('option')).toHaveCount(1);
  await expect(dialog).toContainText('Inițial');
  await expect(dialog).toContainText('Revizuit');
  await page.keyboard.press('Escape');
  const download = page.waitForEvent('download', { timeout: 20000 });
  await button(page, 'Export PDF A4').click();
  const bytes = await readFile(await (await download).path());
  expect(bytes.toString('ascii', 0, 5)).toBe('%PDF-');
  const task = getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBeGreaterThanOrEqual(2);
    const texts: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(''));
    }
    expect(texts.join(' ')).toContain(sample);
    expect(texts.at(-1)).toContain('Finalul documentului');
  } finally {
    await task.destroy();
  }
});
