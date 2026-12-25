import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
  type PageScreenshotOptions,
} from '@playwright/test';
import {
  button,
  field,
  login,
  more,
  optionalAccount,
  settings,
  signInOnNewDevice,
  synced,
} from '../../fixtures/flow';
import { DEMO_NOW, DEMO_PASSWORD, demoBackup } from './demo-practice';

const ROOT = resolve('../..');
const ASSETS = resolve(ROOT, 'docs/assets');

const DEVICE: BrowserContextOptions = {
  locale: 'ro-RO',
  timezoneId: 'Europe/Bucharest',
  colorScheme: 'light',
  reducedMotion: 'reduce',
  deviceScaleFactor: 2,
};
const DESK = { ...DEVICE, viewport: { width: 1280, height: 800 } };
const PHONE = { ...DEVICE, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

/** A page that lives on the morning of the invented practice. */
async function open(browser: Browser, device: BrowserContextOptions, baseURL?: string) {
  const context = await browser.newContext({ ...device, baseURL });
  // Two minutes early: the clock stands still, and moves on once the practice is ready.
  await context.clock.setFixedTime(DEMO_NOW.getTime() - 120_000);
  return context.newPage();
}

/** WebP keeps the text sharp in a quarter of the size of a PNG. Chromium does the encoding. */
async function save(name: string, png: Buffer, encoder: Page) {
  const webp = await encoder.evaluate(async (source) => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')?.drawImage(image, 0, 0);
    return canvas.toDataURL('image/webp', 0.88).split(',')[1] ?? '';
  }, png.toString('base64'));
  await writeFile(resolve(ASSETS, name + '.webp'), Buffer.from(webp, 'base64'));
}

/** A whole practice takes longer to reach the server than one note. */
const settled = (page: Page) =>
  expect(page.getByRole('button', { name: 'Sincronizat' }).first()).toBeAttached({
    timeout: 120_000,
  });
const nav = (page: Page, name: string) =>
  page.getByRole('link', { name, exact: true }).first().click();
async function openAna(page: Page) {
  await nav(page, 'Bibliotecă');
  await page
    .getByTestId('binder-shelf')
    .getByRole('link', { name: /Ana Stoica/ })
    .click();
  await expect(page.getByRole('heading', { name: /Ana Stoica/ })).toBeVisible();
}
async function openLastProtocol(page: Page) {
  await openAna(page);
  await page.getByRole('tab', { name: /Ședințe/ }).click();
  await page
    .getByRole('link', { name: /Protocol \d{4}/ })
    .first()
    .click();
  await expect(page.locator('.tf-accpi-box-5')).toBeVisible();
}
/** Puts an element near the top of the window, under the bar that stays there. */
const bring = (target: Locator, below: number) =>
  target.evaluate((el, gap) => {
    let box = el.parentElement;
    while (
      box &&
      !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))
    )
      box = box.parentElement;
    const scroller = box ?? document.scrollingElement;
    const top = el.getBoundingClientRect().top - (box?.getBoundingClientRect().top ?? 0);
    scroller?.scrollBy(0, top - gap);
  }, below);

test('pictures of the README', async ({ browser, baseURL }) => {
  await mkdir(ASSETS, { recursive: true });
  const encoder = await browser.newPage();
  const shot = async (name: string, page: Page, clip?: PageScreenshotOptions['clip']) => {
    await expect(page.locator('.tf-toast')).toHaveCount(0, { timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(500);
    await save(name, await page.screenshot({ caret: 'hide', clip }), encoder);
  };

  // The practice arrives as a backup, through Settings.
  const desk = await open(browser, DESK, baseURL);
  const account = await optionalAccount(desk);
  await settings(desk, 'Backup');
  await desk.getByLabel('Alege fișierul de backup', { exact: true }).setInputFiles({
    name: 'Backup-Terafolio-demo.json',
    mimeType: 'application/json',
    buffer: demoBackup(),
  });
  await field(desk, 'Parola backup-ului').fill(DEMO_PASSWORD);
  await field(desk, 'Înlocuiește tot').check();
  await button(desk, 'Importă backup').click();
  await desk.getByRole('dialog').getByRole('button').last().click();
  await expect(desk.getByText(/^Backup importat:/).first()).toBeVisible({ timeout: 60_000 });
  await settled(desk);

  // Ana gets an invitation, answers from her phone, and the answer waits on the first screen.
  await desk.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => void (document.title = text) },
    }),
  );
  await openAna(desk);
  await more(desk, 'Portal pacient');
  const pane = desk.getByRole('dialog');
  for (const day of [/23 decembrie/, /6 ianuarie/])
    await pane.getByRole('checkbox', { name: day }).check();
  await pane.getByRole('checkbox', { name: 'Pacientul poate cere o programare' }).check();
  await pane.getByRole('button', { name: /^(joi|Jo)/i }).click();
  for (const hour of ['13:30', '17:00', '18:00'])
    await pane.getByRole('button', { name: hour, exact: true }).click();
  await pane.getByRole('checkbox', { name: /^WHO-5/ }).check();
  await field(desk, 'Mesaj pentru pacient').fill(
    'Bună, Ana! Săptămâna aceasta notează serile în care pleci fără a doua verificare.',
  );
  await button(desk, 'Creează invitația').click();
  await button(desk, 'Copiază linkul').click();
  const invitation = await desk.title();
  await button(desk, 'Arată codul de acces').click();
  const code = await pane.locator('output').innerText();
  await pane.getByRole('button', { name: 'Închide', exact: true }).click();
  await expect(pane).toHaveCount(0);

  const ana = await open(browser, PHONE, baseURL);
  await ana.goto(invitation);
  await field(ana, 'Cod de acces').fill(code);
  await button(ana, 'Deschide portalul').click();
  await button(ana, 'Confirm').first().click();
  await shot('phone-portal', ana);
  await field(ana, 'Mesaj pentru terapeut').fill('Am notat serile de luni și de marți.');
  await button(ana, 'Trimite răspunsul').click();
  await expect(button(ana, 'Actualizează răspunsul')).toBeVisible();
  await ana.context().close();

  await desk.context().clock.setFixedTime(DEMO_NOW);
  await nav(desk, 'Astăzi');
  await expect(desk.getByRole('region', { name: /^Răspunsuri de la pacienți/ })).toBeVisible({
    timeout: 60_000,
  });
  await shot('today', desk);
  await openAna(desk);
  await shot('dossier', desk);
  await more(desk, /Scale & Evoluție/);
  await bring(desk.locator('svg.tf-chart-svg').first(), 284);
  await shot('scales', desk);
  await nav(desk, 'Calendar');
  await button(desk, 'Săptămână').click();
  await shot('calendar', desk);
  await nav(desk, 'Rapoarte');
  await shot('reports', desk);
  await desk.getByRole('link', { name: 'Încasări', exact: true }).click();
  await shot('payments', desk);
  await settings(desk, 'Aspect');
  await shot('appearance', desk);
  await openLastProtocol(desk);
  await bring(desk.locator('.tf-accpi-box-1'), 96);
  await shot('protocol', desk);

  // The same account on a phone.
  const phone = await open(browser, PHONE, baseURL);
  await phone.context().clock.setFixedTime(DEMO_NOW);
  await signInOnNewDevice(phone);
  await login(phone, account.email, account.password);
  await button(phone, 'Continuă fără PIN').click();
  // The reply shows only after the whole practice has arrived. "Sincronizat" is there before, too.
  await expect(phone.getByRole('region', { name: /^Răspunsuri de la pacienți/ })).toBeVisible({
    timeout: 120_000,
  });
  await settled(phone);
  await shot('phone-today', phone);
  await openAna(phone);
  await shot('phone-dossier', phone);
  await phone.emulateMedia({ colorScheme: 'dark' });
  await nav(phone, 'Bibliotecă');
  await shot('phone-library', phone);
  await phone.emulateMedia({ colorScheme: 'light' });

  // Both write in the same box, the computer without a connection.
  const conclusion = 'Rămân cu încrederea ei că poate tolera incertitudinea. ';
  const box = (page: Page) => page.locator('.tf-accpi-box-5');
  await desk.setViewportSize({ width: 1024, height: 640 });
  await desk.context().setOffline(true);
  await box(desk)
    .locator('textarea')
    .fill(conclusion + 'Data viitoare întreb de seara de marți.');
  await expect(desk.getByText(/^Offline · 1 modificare/).first()).toBeVisible();
  await bring(box(desk), 150);
  await shot('conflict-1-offline', desk);
  // A minute later, so the text of the phone is always the newer one.
  await phone.context().clock.setFixedTime(DEMO_NOW.getTime() + 60_000);
  await openLastProtocol(phone);
  await box(phone)
    .locator('textarea')
    .fill(conclusion + 'Data viitoare citim împreună jurnalul de somn.');
  await synced(phone);
  await bring(box(phone), 150);
  await shot('conflict-2-phone', phone);
  await desk.context().setOffline(false);
  await expect(button(desk, 'Compară și rezolvă')).toBeVisible({ timeout: 30_000 });
  await button(desk, 'Compară și rezolvă').click();
  await expect(desk.getByRole('dialog')).toContainText('jurnalul de somn');
  // Past the letterhead, and without the strip that the dialog keeps for the scroll bar.
  await bring(desk.locator('.tf-accpi-box-1'), 96);
  await shot('conflict-3-choice', desk, { x: 0, y: 0, width: 1008, height: 630 });

  // The banner and the picture under it, in both languages.
  const art = await browser.newPage({
    viewport: { width: 1600, height: 960 },
    deviceScaleFactor: 1.25,
  });
  await art.route('http://repo.test/**', (route) =>
    route.fulfill({ path: resolve(ROOT, '.' + new URL(route.request().url()).pathname) }),
  );
  for (const name of ['banner', 'hero'])
    for (const language of ['', '.ro']) {
      await art.goto('about:blank');
      await art.goto('http://repo.test/apps/e2e/capture/readme/' + name + '.html#' + language);
      await art.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode()));
      });
      await save(
        name + language,
        await art.locator('body').screenshot({ omitBackground: true }),
        encoder,
      );
    }
});
