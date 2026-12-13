import { test, expect } from '../fixtures/csp';
import { button, field, onboard } from '../fixtures/flow';

test('works offline from the service worker and syncs pending edits on reconnect', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await onboard(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Seif blocat' })).toBeVisible();
  await field(page, 'PIN de deblocare').fill('124678');
  await button(page, 'Deblochează').click();
  await field(page, 'Denumire cabinet').fill('Cabinet Offline');
  await expect(
    page.getByRole('button', { name: 'Offline · 1 modificare în așteptare' }).first(),
  ).toBeAttached({ timeout: 15000 });

  await context.setOffline(false);
  await expect(page.getByRole('button', { name: 'Sincronizat' }).first()).toBeAttached({
    timeout: 15000,
  });
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await button(page, 'Deblochează').click();
  await expect(field(page, 'Denumire cabinet')).toHaveValue('Cabinet Offline');
});
