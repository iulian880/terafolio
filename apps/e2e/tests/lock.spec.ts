import { test, expect } from '../fixtures/csp';
import { profile, settings, button, field, onboard, pin, submit, synced } from '../fixtures/flow';

test('auto-locks after inactivity, throttles wrong PINs and falls back to the password', async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.clock.install();
  const account = await onboard(page);
  await profile(page);
  await field(page, 'Nume psihoterapeut').fill('Ioana Pop');
  await settings(page, 'Securitate');
  await page.getByRole('radio', { name: '1 minut' }).check();
  await synced(page);

  await page.clock.fastForward('01:05');
  await expect(page.getByRole('heading', { name: 'Seif blocat' })).toBeVisible();
  await expect(page.getByText('Ioana Pop')).toHaveCount(0);
  expect(
    await page
      .locator('input')
      .evaluateAll((inputs) => inputs.some((i) => (i as HTMLInputElement).value === 'Ioana Pop')),
  ).toBe(false);

  const pinField = field(page, 'PIN de deblocare');
  for (let i = 0; i < 5; i++) {
    await pinField.fill('000000');
    await submit(page);
    if (i < 4) await expect(page.getByRole('alert')).toContainText('PIN incorect');
  }
  await expect(page.getByRole('status').filter({ hasText: 'PIN blocat' })).toBeVisible();

  await page.clock.fastForward('00:31');
  for (let i = 0; i < 5; i++) {
    await pinField.fill('000000');
    await submit(page);
    if (i < 4) await expect(page.getByRole('alert')).toContainText('PIN incorect');
  }
  await expect(page.getByRole('alert')).toContainText('Deblochează cu parola contului');
  await expect(field(page, 'Parolă')).toBeVisible();

  await field(page, 'Parolă').fill(account.password);
  await button(page, 'Deblochează').click();
  await expect(page.getByLabel('Cod 2FA (6 cifre)')).toHaveCount(0);
  // Ten wrong PINs delete the PIN on this device, so a new one is required after the password.
  await pin(page);
  await profile(page);
  await expect(field(page, 'Nume psihoterapeut')).toHaveValue('Ioana Pop');
});
