import { randomUUID } from 'node:crypto';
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

async function optionalAccount(page: import('@playwright/test').Page) {
  const email = emailAddress(),
    password = randomUUID();
  await page.goto('/inregistrare');
  await field(page, 'Adresă de email').fill(email);
  await field(page, 'Parolă nouă').fill(password);
  await field(page, 'Confirmă parola').fill(password);
  await field(page, 'Ține minte acest dispozitiv').check();
  await acceptLegal(page);
  await submit(page);
  await expect(page).toHaveURL(/verificare$/);
  await expect(field(page, 'Activează autentificarea în doi pași')).not.toBeChecked();
  await digits(page, codeFrom((await readMail('verify', email)).text, 8));
  await submit(page);
  await button(page, 'Generează kitul de recuperare').click();
  const recoveryCode = await page.locator('code.secret').innerText();
  await kit(page);
  await button(page, 'Continuă fără PIN').click();
  return { email, password, recoveryCode };
}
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
  await expect(page.locator('.dc-binder-code')).toHaveText('BE');
  await page.reload();
  await open.click();
  await expect(page.locator('.dc-binder-code')).toHaveText('BE');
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
  await expect(page.locator('.dc-binder-code')).toHaveText('DS');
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
  await button(page, 'Resetează parola').click();
  await kit(page);
  await button(page, 'Continuă fără PIN').click();
  await expect(page.locator('.dc-binder-code')).toHaveText('DS');
});
