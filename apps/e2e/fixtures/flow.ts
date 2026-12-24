import { expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readMail, codeFrom, recoveryCodeFrom } from './mail';
import { totpFresh } from './totp';
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
export const emailAddress = () => randomUUID() + '@example.test';
export const submit = (page: Page) => page.locator('form button[type=submit]').click();
export async function digits(page: Page, code: string, index = 0) {
  await page.getByRole('group').nth(index).locator('input').first().fill(code);
}
export async function kit(page: Page) {
  const download = page.waitForEvent('download');
  await button(page, 'Descarcă kitul PDF').click();
  const file = await download;
  const stream = await file.createReadStream();
  let prefix = '';
  for await (const part of stream) if (!prefix) prefix = part.toString('latin1').slice(0, 5);
  expect(prefix).toBe('%PDF-');
  await field(page, 'Am salvat codul').check();
  await submit(page);
}
export async function pin(page: Page) {
  await field(page, 'PIN de deblocare').fill('124678');
  await field(page, 'Confirmă PIN-ul').fill('124678');
  await submit(page);
  await expect(page).toHaveURL(/astazi$/);
  await expect(page.getByRole('region', { name: 'Astăzi' })).toBeVisible();
}
export async function profile(page: Page) {
  await page.getByRole('link', { name: 'Setări', exact: true }).click();
  await expect(page).toHaveURL(/setari\/profil$/);
  await expect(field(page, 'Nume psihoterapeut')).toBeVisible();
}
/** Opens one page of Settings from anywhere in the app. */
export async function settings(
  page: Page,
  section: 'Cabinet' | 'Aspect' | 'Securitate' | 'Backup' | 'Ajutor',
) {
  await page.getByRole('link', { name: 'Setări', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Setări' })
    .getByRole('link', { name: new RegExp('^' + section) })
    .click();
}
/** Ticks the two legal acceptance boxes (sign-up and the new-documents screen). */
export async function acceptLegal(page: Page) {
  await page.getByRole('checkbox', { name: /^Am citit și accept/ }).check();
  await page.getByRole('checkbox', { name: /^Accept în mod expres/ }).check();
}
export async function onboard(
  page: Page,
  email = emailAddress(),
  remember?: '30' | '90' | 'always',
) {
  const password = randomUUID();
  await page.goto('/inregistrare');
  await field(page, 'Adresă de email').fill(email);
  await field(page, 'Parolă nouă').fill(password);
  await field(page, 'Confirmă parola').fill(password);
  if (remember) {
    await field(page, 'Ține minte acest dispozitiv').check();
    await page.getByRole('combobox', { name: 'Durată' }).selectOption(remember);
  }
  await acceptLegal(page);
  await submit(page);
  await expect(page).toHaveURL(/verificare$/);
  await field(page, 'Activează autentificarea în doi pași').check();
  await digits(page, codeFrom((await readMail('verify', email)).text, 8));
  await submit(page);
  const totpSecret = await page.getByTestId('totp-secret').innerText();
  await expect(page.locator('img.qr')).toBeVisible();
  await digits(page, await totpFresh(totpSecret));
  await submit(page);
  await expect(page.locator('.codes code')).toHaveCount(10);
  const backupCodes = await page.locator('.codes code').allTextContents();
  const downloaded = page.waitForEvent('download');
  await button(page, 'Descarcă fișierul TXT').click();
  await downloaded;
  await field(page, 'Le-am salvat').check();
  await submit(page);
  const kitStart = Date.now();
  // The account with 2FA asks for the code by email; the one in easy-access.spec.ts does not.
  await expect(field(page, 'Trimite-mi codul și pe email')).not.toBeChecked();
  await field(page, 'Trimite-mi codul și pe email').check();
  await button(page, 'Generează kitul de recuperare').click();
  const recoveryCode = recoveryCodeFrom((await readMail('recovery_kit', email, kitStart)).text);
  if ((await page.locator('code.secret').innerText()) !== recoveryCode)
    throw Error('Email kit mismatch');
  await kit(page);
  await pin(page);
  return { email, password, totpSecret, backupCodes, recoveryCode };
}
/** An account without 2FA and without PIN, remembered on this device. */
export async function optionalAccount(page: Page, always = false) {
  const email = emailAddress(),
    password = randomUUID();
  await page.goto('/inregistrare');
  await field(page, 'Adresă de email').fill(email);
  await field(page, 'Parolă nouă').fill(password);
  await field(page, 'Confirmă parola').fill(password);
  await field(page, 'Ține minte acest dispozitiv').check();
  if (always) await page.getByRole('combobox', { name: 'Durată' }).selectOption('always');
  await acceptLegal(page);
  await submit(page);
  await expect(page).toHaveURL(/verificare$/);
  await expect(field(page, 'Activează autentificarea în doi pași')).not.toBeChecked();
  await digits(page, codeFrom((await readMail('verify', email)).text, 8));
  await submit(page);
  const sent = page.waitForRequest((request) => request.url().endsWith('/recovery-code/rotate'));
  await button(page, 'Generează kitul de recuperare').click();
  const recoveryCode = await page.locator('code.secret').innerText();
  expect((await sent).postData()).not.toContain(recoveryCode);
  await kit(page);
  await button(page, 'Continuă fără PIN').click();
  return { email, password, recoveryCode };
}
export async function logout(page: Page) {
  await page.getByRole('link', { name: /^Securitate/ }).click();
  await button(page, 'Deconectează-te').click();
  await expect(page).toHaveURL(/autentificare$/);
}
/** A device that never had an account: the sign-in address shows the presentation first. */
export async function signInOnNewDevice(page: Page) {
  await page.goto('/autentificare');
  await expect(page).toHaveURL(/bun-venit$/);
  await page.getByRole('link', { name: 'Am deja cont' }).first().click();
  await expect(page).toHaveURL(/autentificare$/);
}
export async function login(page: Page, email: string, password: string) {
  await field(page, 'Adresă de email').fill(email);
  await field(page, 'Parolă').fill(password);
  await submit(page);
}
export async function backup(page: Page, code: string) {
  await button(page, 'Folosește un cod de rezervă').click();
  await field(page, 'Cod de rezervă').fill(code);
  await submit(page);
}
export async function synced(page: Page) {
  // The profile is saved after a 400 ms debounce, then pushed; wait for the indicator to settle.
  await page.waitForTimeout(1000);
  await expect(page.getByRole('button', { name: 'Sincronizat' }).first()).toBeAttached();
}
export async function requestRecovery(page: Page, email: string) {
  const since = Date.now();
  await page.goto('/recuperare');
  await field(page, 'Adresă de email').fill(email);
  await button(page, 'Trimite cod pe email').click();
  await digits(page, codeFrom((await readMail('recovery_code', email, since)).text, 8), 0);
}

export async function createClient(page: Page, code: string, fee?: string) {
  await button(page, '+ Client nou').click();
  await field(page, 'Cod client').fill(code);
  if (fee) await field(page, 'Tarif / ședință (RON)').fill(fee);
  await button(page, 'Creează dosarul').click();
  await expect(page.getByRole('heading', { name: new RegExp('Dosar .*' + code) })).toBeVisible();
}
/** Opens "Mai multe" in a dossier and, when given, one of the entries listed there. */
export async function more(page: Page, entry?: string | RegExp) {
  await page.getByRole('tab', { name: 'Mai multe', exact: true }).click();
  if (entry)
    await page
      .getByRole('tabpanel')
      .getByRole('button', { name: entry, exact: typeof entry === 'string' })
      .click();
}
/** The calendar tools sit in one menu. */
export async function calendarTool(page: Page, name: string) {
  await page.getByRole('button', { name: /^Organizare/ }).click();
  await page.getByRole('dialog').getByRole('button', { name }).click();
}
/** Opens the menu of a protocol and, when given, chooses one of its entries. */
export async function protocolTool(page: Page, name?: string) {
  await button(page, 'Mai multe opțiuni').click();
  const menu = page.getByRole('dialog', { name: 'Mai multe opțiuni' });
  await expect(menu).toBeVisible();
  if (name) await menu.getByRole('button', { name, exact: true }).click();
  return menu;
}
/** Answers save themselves, so leaving a protocol is one tap. */
export const leaveSession = (page: Page) =>
  page.getByRole('link', { name: 'Înapoi la dosar' }).click();
/** Ends the session, says how it was paid, and lands in the dossier. */
export async function finishSession(page: Page, paid?: 'Cash' | 'Card' | 'Transfer') {
  await button(page, 'Încheie').click();
  const checkout = page.getByRole('dialog', { name: 'Încheie ședința' });
  if (paid) {
    await checkout.getByRole('button', { name: 'Plătită', exact: true }).click();
    await checkout.getByRole('button', { name: paid, exact: true }).click();
  }
  await checkout.getByRole('button', { name: 'Încheie și revino la dosar' }).click();
  await expect(checkout).toHaveCount(0);
  await expect(page.getByRole('tab', { name: 'Rezumat', exact: true })).toBeVisible();
}
/** Phones show the ACCPI header as one row until it is opened. */
export async function openAccpiHeader(page: Page) {
  const toggle = page.locator('.tf-accpi-toggle');
  // Attached on every width; visible only where the header can be folded.
  await toggle.waitFor({ state: 'attached' });
  if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === 'false')
    await toggle.click();
}
export const q1 = (page: Page) => field(page, '1. Cum este clientul astăzi?');
export const protocolNumber = (page: Page) => page.getByLabel('Număr protocol', { exact: true });

export async function openProtocol(page: Page, number: string) {
  await page.getByRole('tab', { name: /Ședințe/ }).click();
  await page.getByRole('link', { name: new RegExp('Protocol ' + number) }).click();
  await expect(protocolNumber(page)).toHaveValue(number);
}

/** Waits until the picture of the previous screen is gone, for gestures that depend on layout. */
export async function still(page: Page) {
  // Its animations are not enough: there are none yet while the picture is being taken.
  await page.waitForFunction(() => !document.activeViewTransition);
}

/** Resizes the window. Until the next frame the page is still laid out by the rules of the old width. */
export async function resize(page: Page, width: number, height = 844) {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => new Promise(requestAnimationFrame));
}
