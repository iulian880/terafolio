import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  emailAddress,
  field,
  acceptLegal,
  submit,
  digits,
  button,
  kit,
  login,
  profile,
  logout,
  createClient,
  synced,
  requestRecovery,
} from '../fixtures/flow';
import { readMail, codeFrom } from '../fixtures/mail';
import { totpFresh } from '../fixtures/totp';

async function optionalAccount(page: Page, always = false) {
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
/** The dossiers offered on the first screen once the vault is open. */
const recent = (page: Page) => page.locator('.day-recent strong');

test('Mereu survives a browser restart with the same profile and stops after logout', async ({
  browser,
  baseURL,
  csp,
}, info) => {
  const start = () =>
    browser.browserType().launchPersistentContext(info.outputPath('remembered'), {
      baseURL,
      viewport: info.project.use.viewport,
      isMobile: info.project.use.isMobile,
      hasTouch: info.project.use.hasTouch,
      ignoreHTTPSErrors: info.project.use.ignoreHTTPSErrors,
    });
  let context = await start();
  try {
    const first = await context.newPage();
    await csp(first);
    await optionalAccount(first, true);
    await createClient(first, 'PA');
    await synced(first);
    await context.close();
    context = await start();
    const second = await context.newPage();
    await csp(second);
    await second.goto('/autentificare');
    await expect(recent(second)).toHaveText('PA');
    await profile(second);
    await logout(second);
    await context.close();
    context = await start();
    const third = await context.newPage();
    await csp(third);
    await third.goto('/autentificare');
    await expect(field(third, 'Adresă de email')).toBeVisible();
    await expect(third.locator('.dc-binder-code')).toHaveCount(0);
  } finally {
    await context.close();
  }
});
test('Mereu restores the same account on reload and login links until explicit logout', async ({
  page,
}) => {
  const { email, password } = await optionalAccount(page);
  await createClient(page, 'ME');
  await synced(page);
  await profile(page);
  await logout(page);
  await field(page, 'Ține minte acest dispozitiv').check();
  await page.getByRole('combobox', { name: 'Durată' }).selectOption('always');
  await login(page, email, password);
  await button(page, 'Continuă fără PIN').click();
  const folder = recent(page);
  await expect(folder).toHaveText('ME');
  await synced(page);
  await page.reload();
  await expect(folder).toHaveText('ME');
  const start = page.getByRole('link', { name: 'Adaugă o programare' });
  for (const url of ['/autentificare?din=link', '/bun-venit', '/login', '/']) {
    await page.goto(url);
    await expect(start).toBeVisible();
    await expect(page).toHaveURL(/astazi$/);
  }
  await page.goto('/calendar');
  await expect(button(page, '+ Programare').first()).toBeVisible();
  await page.reload();
  await expect(button(page, '+ Programare').first()).toBeVisible();
  await button(page, 'Blochează acum').click();
  const open = button(page, 'Deschide seiful');
  await expect(open).toBeVisible();
  await page.goto('/autentificare');
  await expect(open).toBeVisible();
  await open.click();
  await expect(folder).toHaveText('ME');
  await page.goto('/autentificare');
  await expect(folder).toHaveText('ME');
  await profile(page);
  await logout(page);
  await page.goto('/');
  await expect(field(page, 'Adresă de email')).toBeVisible();
  await expect(folder).toHaveCount(0);
});

test('no PIN or 2FA: one tap reopens only a live session, then both can be enabled', async ({
  page,
}) => {
  const { email, password } = await optionalAccount(page);
  const skip = button(page, 'Continuă fără PIN'),
    open = button(page, 'Deschide seiful');
  await createClient(page, 'BE');
  await synced(page);
  await button(page, 'Blochează acum').click();
  await expect(open).toBeVisible();
  await expect(page.locator('input')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveCount(1);
  await open.click();
  await expect(recent(page)).toHaveText('BE');
  await page.reload();
  await open.click();
  await expect(recent(page)).toHaveText('BE');
  await profile(page);
  await logout(page);
  await page.reload();
  await expect(page).toHaveURL(/autentificare$/);
  await expect(open).toHaveCount(0);
  await login(page, email, password);
  await skip.click();
  await profile(page);
  await page.getByRole('link', { name: /^Securitate/ }).click();
  await page.getByRole('button', { name: /Activează PIN-ul/ }).click();
  await field(page, 'Parolă curentă').fill(password);
  await field(page, 'PIN de deblocare').fill('124678');
  await field(page, 'Confirmă PIN-ul').fill('124678');
  await submit(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await expect(open).toHaveCount(0);
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await profile(page);
  await page.getByRole('link', { name: /^Securitate/ }).click();
  await page.getByRole('button', { name: /Activează autentificarea în doi pași/ }).click();
  await field(page, 'Parolă curentă').fill(password);
  await submit(page);
  const secret = await page.getByTestId('totp-secret').innerText();
  await page
    .getByRole('group', { name: 'Cod 2FA (6 cifre)' })
    .locator('input')
    .first()
    .fill(await totpFresh(secret));
  await submit(page);
  await expect(page.locator('.codes code')).toHaveCount(10);
});
test('optional account survives session expiry and recovery without a TOTP', async ({
  page,
  context,
}) => {
  const { email, password, recoveryCode } = await optionalAccount(page);
  await createClient(page, 'DS');
  await synced(page);
  await button(page, 'Blochează acum').click();
  const open = button(page, 'Deschide seiful');
  await expect(open).toBeVisible();
  await context.clearCookies();
  await open.click();
  await expect(page).toHaveURL(/autentificare$/);
  await login(page, email, password);
  await expect(recent(page)).toHaveText('DS');
  await page.reload();
  await open.click();
  await profile(page);
  await logout(page);
  await requestRecovery(page, email);
  await field(page, 'Cod de recuperare').fill(recoveryCode);
  await submit(page);
  const next = randomUUID();
  await field(page, 'Parolă nouă').fill(next);
  await field(page, 'Confirmă parola').fill(next);
  const sent = page.waitForRequest((request) => request.url().endsWith('/recovery/complete'));
  await button(page, 'Resetează parola').click();
  const newCode = await page.locator('code.secret').innerText();
  expect((await sent).postData()).not.toContain(newCode);
  await kit(page);
  await button(page, 'Continuă fără PIN').click();
  await expect(recent(page)).toHaveText('DS');
});
