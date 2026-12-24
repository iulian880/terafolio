import { test, expect } from '../fixtures/csp';
import { chromium } from '@playwright/test';
import { profile, backup, digits, login, logout, onboard, pin, submit } from '../fixtures/flow';
import { totpFresh, totpWrong } from '../fixtures/totp';

test('a remembered browser reopens with only a PIN until explicit logout', async ({
  baseURL,
  csp,
}, info) => {
  const start = () =>
    chromium.launchPersistentContext(info.outputPath('profile'), {
      baseURL,
      viewport: info.project.use.viewport,
      isMobile: info.project.use.isMobile,
      hasTouch: info.project.use.hasTouch,
    });
  let context = await start();
  try {
    const first = await context.newPage();
    await csp(first);
    await onboard(first, undefined, 'always');
    await context.close();
    context = await start();
    const second = await context.newPage();
    await csp(second);
    await second.goto('/');
    await expect(second).toHaveURL(/deblocare$/);
    await second.getByLabel('PIN de deblocare', { exact: true }).fill('124678');
    await submit(second);
    await profile(second);
    await second.getByRole('link', { name: /^Securitate/ }).click();
    await expect(second.getByText(/Memorat mereu/)).toBeVisible();
    await logout(second);
    await context.close();
    context = await start();
    const third = await context.newPage();
    await csp(third);
    await third.goto('/');
    await expect(third).toHaveURL(/autentificare$/);
  } finally {
    await context.close();
  }
});

test('login requires TOTP, rejects a wrong code and accepts a fresh one', async ({ page }) => {
  const account = await onboard(page);
  await profile(page);
  await logout(page);
  const remember = page.getByRole('checkbox', { name: 'Ține minte acest dispozitiv' });
  await expect(remember).not.toBeChecked();
  await remember.check();
  const duration = page.getByRole('combobox', { name: 'Durată' });
  await expect(duration).toHaveValue('30');
  await duration.selectOption('90');
  await login(page, account.email, account.password);
  await expect(page.getByRole('heading', { name: 'Confirmă autentificarea' })).toBeVisible();
  await digits(page, totpWrong(account.totpSecret));
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Cod greșit sau deja folosit');
  await digits(page, await totpFresh(account.totpSecret));
  await submit(page);
  await pin(page);
  const session = (await page.context().cookies()).find(
    (c) => c.name === '__Host-terafolio_session',
  );
  expect(session?.expires).toBeGreaterThan(Date.now() / 1000 + 89 * 86400);
  await page.goto('/autentificare');
  await expect(page).toHaveURL(/deblocare$/);
  await page.getByLabel('PIN de deblocare', { exact: true }).fill('124678');
  await submit(page);
  await expect(page).toHaveURL(/astazi$/);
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
