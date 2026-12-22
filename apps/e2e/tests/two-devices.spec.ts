import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  profile,
  settings,
  digits,
  field,
  login,
  onboard,
  pin,
  submit,
  synced,
  signInOnNewDevice,
} from '../fixtures/flow';
import { totpFresh } from '../fixtures/totp';

const settled = (page: Page) =>
  expect(page.getByRole('button', { name: 'Sincronizat' }).first()).toBeAttached({
    timeout: 15000,
  });

test('two devices merge field edits and the last writer wins on the same field', async ({
  page: a,
  browser,
  csp,
}) => {
  test.setTimeout(150000);
  const account = await onboard(a);
  await profile(a);
  const deviceB = await browser.newContext({
    baseURL: 'http://localhost:8787',
    viewport: a.viewportSize(),
  });
  const b = await deviceB.newPage();
  await csp(b);
  try {
    await signInOnNewDevice(b);
    await login(b, account.email, account.password);
    await digits(b, await totpFresh(account.totpSecret));
    await submit(b);
    await pin(b);
    await profile(b);

    // Different fields edited concurrently, one device offline: both edits survive.
    await a.context().setOffline(true);
    await field(a, 'Denumire cabinet').fill('Cabinet Aurora');
    await settings(a, 'Aspect');
    await a.getByRole('radio', { name: 'Piersică' }).check();
    await field(b, 'Nume psihoterapeut').fill('Ioana Pop');
    await settings(b, 'Aspect');
    await b.getByRole('radio', { name: 'Studio' }).check();
    await synced(b);
    await a.context().setOffline(false);
    await settled(a);
    for (const page of [a, b]) {
      await profile(page);
      await expect(field(page, 'Denumire cabinet')).toHaveValue('Cabinet Aurora', {
        timeout: 15000,
      });
      await expect(field(page, 'Nume psihoterapeut')).toHaveValue('Ioana Pop', {
        timeout: 15000,
      });
      await expect(page.locator('html')).toHaveAttribute('data-palette', 'peach', {
        timeout: 15000,
      });
      await expect(page.locator('html')).toHaveAttribute('data-design', 'studio', {
        timeout: 15000,
      });
    }

    // Same field edited on both devices: the later edit (B) wins everywhere.
    await a.context().setOffline(true);
    await field(a, 'Nume psihoterapeut').fill('Ioana A');
    await a.waitForTimeout(600);
    await field(b, 'Nume psihoterapeut').fill('Ioana B');
    await synced(b);
    await a.context().setOffline(false);
    await settled(a);
    for (const page of [a, b])
      await expect(field(page, 'Nume psihoterapeut')).toHaveValue('Ioana B', { timeout: 15000 });
  } finally {
    await deviceB.close();
  }
});
