import { test, expect } from '../fixtures/csp';
import { test as plain } from '@playwright/test';
import { logout, onboard, settings } from '../fixtures/flow';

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
  await settings(page, 'Ajutor');
  // Signed-in testers can reach the developer from Settings.
  await expect(page.getByRole('link', { name: 'petcuiulian@icloud.com' })).toHaveAttribute(
    'href',
    'mailto:petcuiulian@icloud.com',
  );
  await expect(page.getByRole('link', { name: '+40 747 102 040' })).toHaveAttribute(
    'href',
    'tel:+40747102040',
  );
  // …and read the legal documents without leaving the unlocked app.
  await page.getByRole('link', { name: 'Termeni și condiții' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Termeni și condiții' })).toBeVisible();
  await page.getByRole('button', { name: 'Înapoi' }).click();
  await expect(page).toHaveURL(/setari\/ajutor$/);
  await logout(page);
  await page.goto('/');
  await expect(page).toHaveURL(/autentificare$/);
  await page.getByRole('link', { name: 'Ce este Terafolio?' }).click();
  await expect(page).toHaveURL(/bun-venit$/);
  await page.getByRole('link', { name: 'Am deja cont' }).first().click();
  await expect(page).toHaveURL(/autentificare$/);
});

test('the legal documents are public pages linked from the landing', async ({ page }) => {
  await page.goto('/bun-venit');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Termeni și condiții' }).click();
  await expect(page).toHaveURL(/termeni$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Termeni și condiții' })).toBeVisible();
  await expect(page.getByText(/^Versiunea din \d{1,2} \p{L}+ \d{4}$/u)).toBeVisible();
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'Politica de confidențialitate' })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Politica de confidențialitate' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Înapoi' }).click();
  await expect(page).toHaveURL(/termeni$/);
  // A first visit straight to a document, with no history in the app.
  await page.goto('/acord-prelucrare');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Acordul de prelucrare a datelor' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Înapoi' })).toHaveCount(0);
});

test('the sign-in screen opens the legal documents in a new tab', async ({ page }) => {
  await page.goto('/bun-venit');
  await page.getByRole('link', { name: 'Am deja cont' }).first().click();
  const terms = page.getByRole('link', { name: 'Termeni și condiții' });
  await expect(terms).toHaveAttribute('target', '_blank');
  const [tab] = await Promise.all([page.context().waitForEvent('page'), terms.click()]);
  await expect(tab.getByRole('heading', { level: 1, name: 'Termeni și condiții' })).toBeVisible();
  await tab.close();
  await expect(page).toHaveURL(/autentificare$/);
});

test('the landing page ships as its own chunk', async ({ page }) => {
  const chunk = page.waitForRequest(/assets\/LandingScreen-[\w-]+\.js$/);
  await page.goto('/');
  await chunk;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HEADLINE);
});

test('on a phone the leaning spine stays whole inside its row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/bun-venit');
  const row = page.locator('.lp-spines');
  // The static preview is replaced by the interactive shelf on startup.
  await expect(async () => {
    await row.scrollIntoViewIfNeeded();
  }).toPass({ timeout: 8000 });
  const fit = await row.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const spines = [...el.querySelectorAll('[role="tab"]')].map((s) => s.getBoundingClientRect());
    return {
      vertical: el.scrollHeight - el.clientHeight,
      leftmost: Math.min(...spines.map((s) => s.left)) - box.left,
    };
  });
  expect(fit.vertical).toBeLessThanOrEqual(0);
  expect(fit.leftmost).toBeGreaterThanOrEqual(0);
});

test('a device without an account that opens the sign-in address sees the presentation first', async ({
  page,
}) => {
  await page.goto('/autentificare');
  await expect(page).toHaveURL(/bun-venit$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HEADLINE);
  await page.getByRole('link', { name: 'Am deja cont' }).first().click();
  await expect(page).toHaveURL(/autentificare$/);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Autentificare' })).toBeVisible();
  await expect(page).toHaveURL(/autentificare$/);
});

// Plain Playwright test: the aborted chunk logs console errors on purpose, which the strict
// no-console-error fixture would (rightly) reject everywhere else.
plain('a page that fails to load says so in Romanian and recovers on reload', async ({ page }) => {
  const chunk = /assets\/LandingScreen-[\w-]+\.js$/;
  await page.route(chunk, (route) => route.abort());
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Pagina nu s-a putut afișa' }),
  ).toBeVisible();
  await page.unroute(chunk);
  await page.getByRole('button', { name: 'Reîncarcă pagina' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(HEADLINE);
});
