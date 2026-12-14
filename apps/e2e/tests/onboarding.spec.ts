import { test, expect } from '../fixtures/csp';
import { profile, onboard } from '../fixtures/flow';
test('creates an account with mandatory TOTP, recovery PDF and PIN', async ({ page }) => {
  await onboard(page);
  await profile(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
