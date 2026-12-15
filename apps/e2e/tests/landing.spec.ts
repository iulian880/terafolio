import { test, expect } from '../fixtures/csp';
import { logout, onboard, profile } from '../fixtures/flow';

const HEADLINE = 'Tot cabinetul tău, într-un loc sigur și accesibil de oriunde.';

test('a new visitor lands on the presentation and can start registering', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/bun-venit$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HEADLINE);
  await page.getByRole('tab', { name: 'Plăți' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Plăți' })).toBeVisible();
  await page.getByRole('link', { name: 'Creează cont gratuit' }).first().click();
  await expect(page).toHaveURL(/inregistrare$/);
});

test('after logging out the device goes straight to sign-in', async ({ page }) => {
  await onboard(page);
  await profile(page);
  await logout(page);
  await page.goto('/');
  await expect(page).toHaveURL(/autentificare$/);
  await page.getByRole('link', { name: 'Ce este Terafolio?' }).click();
  await expect(page).toHaveURL(/bun-venit$/);
  await page.getByRole('link', { name: 'Am deja cont' }).first().click();
  await expect(page).toHaveURL(/autentificare$/);
});

test('the landing page ships as its own chunk', async ({ page, request }) => {
  const shell = await (await request.get('/')).text();
  expect(shell).not.toContain('LandingScreen');
  const chunk = page.waitForRequest(/assets\/LandingScreen-[\w-]+\.js$/);
  await page.goto('/');
  await chunk;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HEADLINE);
});
