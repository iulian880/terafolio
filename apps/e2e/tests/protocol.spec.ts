import { readFile } from 'node:fs/promises';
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
  synced,
  openAccpiHeader,
} from '../fixtures/flow';
import { measureFields } from '../capture/field-layout';

test('all ten ACCPI fields can be edited, saved and exported as an offline PDF form', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'AB21');
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('0001');
  await expect(page.getByRole('article').locator('input,textarea')).toHaveCount(10);
  const answers = [
    'Știință și încredere.\nAl doilea rând.',
    'Țintă',
    'Acțiune',
    'Observații',
    'Încheiere',
  ];
  await openAccpiHeader(page);
  await protocolNumber(page).fill('R-023');
  await field(page, 'Data').fill('2026-03-15');
  await field(page, 'Psihoterapeut').fill('Ioana Șerban');
  await field(page, 'ID client').fill('ID-21');
  await field(page, 'Ședința nr.').fill('07');
  await synced(page);
  await button(page, 'Salvează și închide').click();
  await page.getByRole('tab', { name: /Ședințe/ }).click();
  await page.getByRole('link', { name: /Protocol 0001/ }).click();
  await expect(protocolNumber(page)).toHaveValue('R-023');
  await expect(field(page, 'ID client')).toHaveValue('ID-21');
  const boxes = page.getByRole('article').locator('textarea');
  const first = boxes.first();
  await first.fill('Text lung fără spații\n' + 'ș'.repeat(1000));
  expect(await first.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  for (const [i, text] of answers.entries()) await boxes.nth(i).fill(text);
  await page.evaluate(() => document.fonts.ready);
  expect((await page.evaluate(measureFields)).fieldIssues).toEqual([]);
  await synced(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // An installed worker alone cannot serve the first tab's lazy PDF module.
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.context().setOffline(true);
  try {
    const download = page.waitForEvent('download', { timeout: 20000 });
    await button(page, 'PDF editabil').click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('Protocol-0001-AB21-sed1-editabil.pdf');
    const bytes = await readFile(await file.path());
    const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
    try {
      const pdf = await task.promise;
      expect(pdf.numPages).toBe(1);
      const widgets = (await (await pdf.getPage(1)).getAnnotations()).filter(
        (a) => a.subtype === 'Widget',
      );
      expect(widgets.map((w) => w.fieldValue)).toEqual([
        'R-023',
        '15.03.2026',
        'Ioana Șerban',
        'ID-21',
        '07',
        ...answers,
      ]);
      expect(widgets.every((w) => !w.readOnly && w.hasAppearance)).toBe(true);
      expect(widgets.slice(5).every((w) => w.multiLine)).toBe(true);
      const tops = [138, 195, 195, 195, 195, 260, 357, 438, 551, 664];
      for (const [i, top] of tops.entries())
        expect(841.89 - widgets[i].rect[3]).toBeCloseTo(top, 1);
      // Edit the actual PDF outside the app, save it and read the annotations back.
      const amended = widgets.map((w) => w.fieldValue + ' Șț');
      widgets.forEach((w, i) => pdf.annotationStorage.setValue(w.id, { value: amended[i] }));
      const saved = getDocument({ data: await pdf.saveDocument() });
      try {
        const pageOne = await (await saved.promise).getPage(1);
        expect((await pageOne.getAnnotations()).map((w) => w.fieldValue)).toEqual(amended);
      } finally {
        await saved.destroy();
      }
    } finally {
      await task.destroy();
    }
  } finally {
    await page.context().setOffline(false);
  }
});

test('ACCPI finalization, number reuse, focus, revision and multipage Romanian PDF', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'HV72');
  const start = button(page, '+ Ședință nouă');
  await start.click();
  const number = protocolNumber(page);
  await expect(number).toHaveValue('0001');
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
  await expect(number).toHaveValue('0002');
  const original = page.url();
  await synced(page);
  const close = button(page, 'Salvează și închide');
  await close.click();
  await expect(page.getByRole('tab', { name: 'Ședințe (1)' })).toBeVisible();
  await start.click();
  await expect(number).toHaveValue('0002');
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
  await openAccpiHeader(page);
  await field(page, 'Psihoterapeut').fill('W'.repeat(120));
  await field(page, 'ID client').fill('W'.repeat(32));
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
      for (const item of content.items) {
        if ('str' in item && item.str.includes('WW')) {
          const x = item.transform[4];
          expect(x + item.width).toBeLessThan(x < 298 ? 298 : 556);
        }
      }
      texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(''));
    }
    expect(texts.join(' ')).toContain(sample);
    expect(texts.join('').match(/W/g)).toHaveLength(152);
    expect(texts.at(-1)).toContain('Finalul documentului');
  } finally {
    await task.destroy();
  }
});
