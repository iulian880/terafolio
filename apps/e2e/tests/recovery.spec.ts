import { randomUUID } from 'node:crypto';
import { test, expect } from '../fixtures/csp';
import {
  button,
  digits,
  field,
  kit,
  login,
  logout,
  profile,
  onboard,
  pin,
  requestRecovery,
  submit,
  synced,
} from '../fixtures/flow';
import { readMail, recoveryCodeFrom } from '../fixtures/mail';
import { totpFresh } from '../fixtures/totp';

test('recovers the account with email code, recovery code and TOTP without losing data', async ({
  page,
}) => {
  test.setTimeout(120000);
  const account = await onboard(page);
  await profile(page);
  await field(page, 'Nume psihoterapeut').fill('Ioana Pop');
  await synced(page);
  await logout(page);

  await requestRecovery(page, account.email);
  await field(page, 'Cod de recuperare').fill(account.recoveryCode);
  await digits(page, await totpFresh(account.totpSecret), 1);
  await submit(page);
  const password = randomUUID();
  await field(page, 'Parolă nouă').fill(password);
  await field(page, 'Confirmă parola').fill(password);
  await field(page, 'Trimite-mi codul și pe email').check();
  const since = Date.now();
  await button(page, 'Resetează parola').click();
  const newCode = await page.locator('code.secret').innerText();
  expect(newCode).not.toBe(account.recoveryCode);
  expect(recoveryCodeFrom((await readMail('recovery_kit', account.email, since)).text)).toBe(
    newCode,
  );
  await kit(page);
  await pin(page);
  await profile(page);
  await expect(field(page, 'Nume psihoterapeut')).toHaveValue('Ioana Pop');

  await logout(page);
  await login(page, account.email, account.password);
  await expect(page.getByRole('alert')).toContainText('Adresa de email sau parola este incorectă');

  await requestRecovery(page, account.email);
  await field(page, 'Cod de recuperare').fill(account.recoveryCode);
  await digits(page, await totpFresh(account.totpSecret), 1);
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Cod de recuperare greșit.');
});
