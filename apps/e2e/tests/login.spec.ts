import { test, expect } from '../fixtures/csp';
import { profile, backup, digits, login, logout, onboard, pin, submit } from '../fixtures/flow';
import { totpFresh, totpWrong } from '../fixtures/totp';

test('login requires TOTP, rejects a wrong code and accepts a fresh one', async ({ page }) => {
  const account = await onboard(page);
  await profile(page);
  await logout(page);
  await login(page, account.email, account.password);
  await expect(page.getByRole('heading', { name: 'Confirmă autentificarea' })).toBeVisible();
  await digits(page, totpWrong(account.totpSecret));
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Cod greșit sau deja folosit');
  await digits(page, await totpFresh(account.totpSecret));
  await submit(page);
  await pin(page);
  await profile(page);
});

test('a backup code works exactly once', async ({ page }) => {
  const account = await onboard(page);
  await profile(page);
  const code = account.backupCodes[0] ?? '';
  await logout(page);
  await login(page, account.email, account.password);
  await backup(page, code);
  await pin(page);
  await profile(page);
  await logout(page);
  await login(page, account.email, account.password);
  await backup(page, code);
  await expect(page.getByRole('alert')).toContainText('Cod greșit sau deja folosit');
  await expect(page).toHaveURL(/autentificare$/);
});
