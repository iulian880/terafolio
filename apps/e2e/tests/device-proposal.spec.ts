import { test, expect } from '../fixtures/csp';
import { button, field, onboard, createClient, settings } from '../fixtures/flow';
test('proposal works without authentication, tracking calls or background data', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (req) => {
    if (new URL(req.url()).pathname.startsWith('/api/')) requests.push(new URL(req.url()).pathname);
  });
  await page.goto('/calendar/propunere#v1/50/2035-05-04T10:00,2035-05-06T09:30');
  await expect(page.getByRole('heading', { name: 'Alege ora potrivită' })).toBeVisible();
  await page.getByRole('radio').last().check();
  await expect(page.locator('.dc-proposal-reply')).toContainText('09:30');
  await expect(page.locator('.dc-proposal-reply')).toContainText('Aștept confirmarea.');
  expect(requests).toEqual([]);
});
test('a virtual authenticator can enroll, unlock and revoke the local vault key', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'CDP authenticator test');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: true,
    },
  });
  await onboard(page);
  await createClient(page, 'PRF');
  await settings(page, 'Securitate');
  const enable = 'Activează cheia de acces';
  await button(page, enable).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('PIN curent', { exact: true }).fill('124678');
  await d.getByRole('button', { name: enable, exact: true }).click();
  await expect(button(page, 'Dezactivează cheia de acces')).toBeVisible();
  await button(page, 'Blochează acum').click();
  await button(page, 'Deblochează cu dispozitivul').click();
  await expect(page.locator('.day-recent strong')).toHaveText('PRF');
  await settings(page, 'Securitate');
  const disable = 'Dezactivează cheia de acces';
  await button(page, disable).click();
  await d.getByLabel('PIN curent', { exact: true }).fill('124678');
  await d.getByRole('button', { name: disable, exact: true }).click();
  await expect(button(page, enable)).toBeVisible();
  await button(page, 'Blochează acum').click();
  await expect(field(page, 'PIN de deblocare')).toBeVisible();
  await expect(button(page, 'Deblochează cu dispozitivul')).toHaveCount(0);
});
