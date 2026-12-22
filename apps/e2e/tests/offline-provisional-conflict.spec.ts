import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  digits,
  login,
  onboard,
  openProtocol,
  pin,
  protocolNumber,
  q1,
  submit,
  synced,
  signInOnNewDevice,
  protocolTool,
} from '../fixtures/flow';
import { totpFresh } from '../fixtures/totp';

test('provisional client and protocol reconcile before PDF and print are enabled', async ({
  page,
  context,
}) => {
  await onboard(page);
  await context.setOffline(true);
  await createClient(page, 'QP32');
  await expect(page.getByText('Provizoriu', { exact: true }).first()).toBeVisible();
  await button(page, '+ Ședință nouă').click();
  await expect(protocolNumber(page)).toHaveValue('Provizoriu');
  const menu = await protocolTool(page);
  const paper = ['Export PDF A4', 'PDF editabil', 'Printare'].map((name) =>
    menu.getByRole('button', { name, exact: true }),
  );
  for (const action of paper) await expect(action).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.getByText(/Exportul PDF și printarea sunt disponibile/)).toBeVisible();
  await q1(page).fill('Observație offline');
  await expect(page.getByRole('button', { name: /Offline · 2 modificări/ }).first()).toBeAttached();
  await context.setOffline(false);
  await expect(protocolNumber(page)).toHaveValue('0001', { timeout: 15000 });
  await expect(page.getByLabel('ID client', { exact: true })).toHaveValue('#001 · QP32');
  await protocolTool(page);
  for (const action of paper) await expect(action).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(q1(page)).toHaveValue('Observație offline');
  await page.getByRole('link', { name: 'Înapoi la dosar' }).click();
  await expect(page.getByRole('heading', { name: 'Dosar #001 · QP32' })).toBeVisible();
  await expect(page.getByText('Provizoriu', { exact: true })).toHaveCount(0);
});

test('concurrent q1 edits preserve both versions and converge after resolution', async ({
  page: a,
  browser,
  csp,
  baseURL,
}) => {
  const account = await onboard(a);
  await createClient(a, 'LX73');
  await button(a, '+ Ședință nouă').click();
  await q1(a).fill('Text comun');
  await synced(a);
  const device = await browser.newContext({ baseURL, viewport: a.viewportSize() });
  try {
    const b = await device.newPage();
    await csp(b);
    await signInOnNewDevice(b);
    await login(b, account.email, account.password);
    await digits(b, await totpFresh(account.totpSecret));
    await submit(b);
    await pin(b);
    await b.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
    await button(b, 'Listă').click();
    await b.getByRole('link', { name: 'LX73' }).click();
    await openProtocol(b, '0001');
    await expect(q1(b)).toHaveValue('Text comun');
    await a.context().setOffline(true);
    await q1(a).fill('Prima interpretare');
    await expect(
      a.getByRole('button', { name: 'Offline · 1 modificare în așteptare' }).first(),
    ).toBeAttached();
    await q1(b).fill('A doua interpretare');
    await synced(b);
    await a.context().setOffline(false);
    const compare = button(a, 'Compară și rezolvă');
    await expect(compare).toBeVisible({ timeout: 15000 });
    await expect(q1(a)).toHaveValue('A doua interpretare');
    await compare.click();
    const sheet = a.getByRole('dialog');
    await expect(sheet).toContainText('Prima interpretare');
    await expect(sheet).toContainText('A doua interpretare');
    await button(a, 'Combină ambele').click();
    for (const page of [a, b]) {
      await expect(q1(page)).toHaveValue('A doua interpretare\n\nPrima interpretare', {
        timeout: 15000,
      });
      await expect(button(page, 'Compară și rezolvă')).toHaveCount(0);
    }
  } finally {
    await device.close();
  }
});
