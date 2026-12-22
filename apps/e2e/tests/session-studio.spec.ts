import { readFile } from 'node:fs/promises';
import { test, expect } from '../fixtures/csp';
import {
  button,
  field,
  onboard,
  createClient,
  openProtocol,
  q1,
  synced,
  more,
  finishSession,
  leaveSession,
  protocolTool,
  settings,
} from '../fixtures/flow';
import { pdfPages } from '../fixtures/pdf';
import { measureFields } from '../capture/field-layout';

test('timer, private scratch pad, payment and optional next visit in a single workflow', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'K33');
  await button(page, '+ Ședință nouă').click();
  await button(page, 'Pornește cronometrul').click();
  await button(page, 'Notițe').click();
  await field(page, 'Notițe rapide').fill('Reper de test');
  await expect(page.locator('.studio-clock strong')).not.toHaveText('00:00');
  await button(page, 'Pauză cronometrul').click();
  await leaveSession(page);
  await openProtocol(page, '0001');
  await button(page, 'Continuă cronometrul').click();
  await button(page, 'Notițe').click();
  await expect(field(page, 'Notițe rapide')).toHaveValue('Reper de test');
  await q1(page).fill('Primul răspuns');
  await button(page, 'Încheie').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Plătită', exact: true }).click();
  await dialog.getByLabel('Sumă (RON)').fill('275');
  await dialog.getByRole('button', { name: 'Card', exact: true }).click();
  await dialog.getByLabel('Programează următoarea ședință').check();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
      .toBeLessThanOrEqual(1);
    await expect.poll(async () => (await page.evaluate(measureFields)).fieldIssues).toEqual([]);
  }
  await button(page, 'Încheie și alege ora').click();
  await expect(dialog).toContainText('Programare nouă');
  await dialog.getByRole('button', { name: 'Salvează', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Ședințe (1)' })).toBeVisible();
  await more(page);
  await expect(button(page, 'Programări (1)')).toBeVisible();
  await synced(page);
  await openProtocol(page, '0001');
  await expect(page.locator('.dc-protocol-payment')).toHaveAttribute(
    'data-payment-status',
    'platita',
  );
  await expect(page.locator('.dc-protocol-payment input[type=number]')).toHaveValue('275');
  await expect(page.locator('.dc-protocol-payment select')).toHaveValue('card');
  await expect(button(page, 'Încheie')).toHaveCount(0);
  await q1(page).fill('Al doilea răspuns');
  await protocolTool(page, 'Versiuni anterioare (1)');
  await button(page, 'Restaurează răspunsurile').click();
  await button(page, 'Confirmă restaurarea').click();
  await expect(q1(page)).toHaveValue('Primul răspuns');
  const menu = await protocolTool(page);
  await expect(menu.getByRole('button', { name: 'Versiuni anterioare (2)' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.dc-protocol-payment input[type=number]')).toHaveValue('275');
});

test('family members, reusable worksheets, PDF export and a payment collected from Astăzi', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'L77', '260');
  await more(page, 'Genogramă');
  await field(page, 'Inițiale').fill('SF');
  await button(page, 'Adaugă persoana').click();
  await expect(page.locator('.family-list')).toContainText('SF');
  await page.getByRole('dialog').getByRole('button', { name: 'Închide', exact: true }).click();
  await more(page, 'Fișe de lucru');
  await button(page, 'Jurnal de observație').click();
  await button(page, 'Salvează ca șablon').click();
  await button(page, 'Confirmă salvarea').click();
  await expect(page.getByRole('dialog')).toContainText('Șabloanele mele (1)');
  const downloaded = page.waitForEvent('download', { timeout: 20000 });
  await button(page, 'Descarcă fișa PDF').click();
  expect((await downloaded).suggestedFilename()).toBe('Fisa-de-lucru.pdf');
  await page.getByRole('dialog').getByRole('button', { name: 'Închide', exact: true }).click();
  await button(page, '+ Ședință nouă').click();
  await q1(page).fill('Exemplu de test');
  await leaveSession(page);
  const today = page.getByRole('link', { name: 'Astăzi', exact: true });
  await today.click();
  const desk = page.getByRole('main');
  await expect(desk.getByText('Protocoale de finalizat (1)')).toBeVisible();
  await expect(desk).not.toContainText('De încasat');
  await desk.getByRole('link', { name: /L77 · Ședința 1/ }).click();
  await expect(q1(page)).toHaveValue('Exemplu de test');

  // Ended without a payment: Astăzi asks for it, and a wrong tap can be undone.
  await finishSession(page);
  await today.click();
  const owed = desk.getByRole('region', { name: 'De încasat' });
  await expect(owed).toContainText('260 RON');
  const collect = async (method: string) => {
    await owed.getByRole('button', { name: /^Încasează/ }).click();
    await owed.getByRole('button', { name: method, exact: true }).click();
    await expect(owed).toHaveCount(0);
  };
  await collect('Cash');
  await expect(page.getByText('Încasat 260 RON · Cash')).toBeVisible();
  await button(page, 'Anulează').click();
  await expect(owed).toContainText('260 RON');
  await collect('Card');
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await page.locator('a.dc-binder').click();
  await openProtocol(page, '0001');
  await expect(field(page, 'Metodă plată')).toHaveValue('card');
});

test('the therapy agreement, from the practice’s own text to the signed copy', async ({ page }) => {
  await onboard(page);
  await settings(page, 'Cabinet');
  await field(page, 'Nume psihoterapeut').fill('Ioana Pop');
  await page.getByRole('link', { name: 'Acord terapeutic și GDPR' }).click();
  await field(page, 'Adresa cabinetului').fill('Str. Lalelelor 3, Cluj-Napoca');
  await field(page, 'Telefon').fill('0700 000 000');
  await field(page, 'Forma de psihoterapie').fill('integrativă');
  await page.getByText('Textul acordului', { exact: true }).click();
  await field(page, 'Plata').fill('Plata se face lunar, prin transfer.');
  await field(page, 'Ședințele online').fill('');
  await field(page, 'Am citit textul și îl folosesc').check();
  await page.setViewportSize({ width: 320, height: 844 });
  expect((await page.evaluate(measureFields)).fieldIssues).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await createClient(page, 'N31', '260');
  await button(page, 'Pregătește acordul').click();
  const sheet = page.getByRole('dialog', { name: 'Acord și GDPR' });
  await expect(sheet).toContainText('o dată pe săptămână, 50 de minute, 260 RON pe ședință.');
  // The practice is filled in and its text was read: nothing is missing.
  await expect(sheet.getByRole('link')).toHaveCount(0);
  expect((await page.evaluate(measureFields)).fieldIssues).toEqual([]);
  await field(page, 'Numele de pe document').fill('Andrei Ștefănescu');
  const downloaded = page.waitForEvent('download', { timeout: 20000 });
  await button(page, 'Descarcă acordul PDF').click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toBe('Acord-terapeutic-N31.pdf');
  const pages = await pdfPages(await readFile(await file.path()));
  expect(pages).toHaveLength(3);
  const text = pages.join(' ');
  for (const expected of [
    'Ioana Pop',
    'Str. Lalelelor 3, Cluj-Napoca',
    'integrativă',
    'Andrei Ștefănescu',
    '260 RON',
    'Plata se face lunar, prin transfer.',
    'Informare despre datele personale',
    'Pagina 3 din 3',
  ])
    expect(text).toContain(expected);
  expect(text).not.toContain('Ședințele online');

  // The name was only for the document; the dossier waits for the signature.
  await sheet.getByRole('button', { name: 'Închide', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('main')).not.toContainText('Ștefănescu');
  await expect(page.getByText('De semnat', { exact: true })).toBeVisible();
  await button(page, 'Semnat azi').click();
  await expect(page.getByText('De semnat', { exact: true })).toHaveCount(0);
  await synced(page);
  await more(page, /^Acord și GDPR/);
  await page.getByLabel('Adaugă copia semnată').setInputFiles({
    name: 'scan.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%\u00e2\n1 0 obj\n<<>>\nendobj\n%%EOF'),
  });
  await expect(sheet.getByText('Copia semnată este în Documente.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Închide', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await button(page, 'Documente (1)').click();
  await expect(page.getByText(/^Acord semnat [\d.]+\.pdf$/)).toBeVisible();
});

test('the new session button stays in place while the dossier syncs', async ({ page }) => {
  await onboard(page);
  await synced(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/sync/push', async (route) => {
    await held;
    await route.continue();
  });
  await createClient(page, 'M21');
  const sync = (name: string) => page.getByRole('button', { name }).first();
  const newSession = button(page, '+ Ședință nouă');
  const widths = [320, 375, 390, 768];
  const positions = async () => {
    const tops: number[] = [];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      // Narrow screens show the dossier alone; measure once the shelf beside it is gone.
      await expect(page.getByTestId('binder-shelf')).toHaveCount(0);
      tops.push(Math.round(await newSession.evaluate((el) => el.getBoundingClientRect().y)));
    }
    return tops;
  };
  await expect(sync('Se sincronizează…')).toBeAttached();
  const syncing = await positions();
  release();
  await expect(sync('Sincronizat')).toBeAttached();
  expect(await positions()).toEqual(syncing);
});
