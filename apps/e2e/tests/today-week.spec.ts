import { test, expect } from '../fixtures/csp';
import type { Locator } from '@playwright/test';
import { button, createClient, field, more, onboard, q1 } from '../fixtures/flow';

test('the day starts a session and the week places appointments on their hours', async ({
  page,
}, info) => {
  const wide = !info.project.use.isMobile;
  await onboard(page);
  await createClient(page, 'TW1');
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await button(page, 'Săptămână').click();
  // Wednesday, so that neither edge of the week is involved.
  const day = page.locator('[data-week-date]').nth(2);
  const book = async (time: string) => {
    await field(page, 'Client').selectOption({ index: 1 });
    if (time) await field(page, 'Ora de început').fill(time);
    await page.getByRole('dialog').getByRole('button', { name: 'Salvează', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await day.locator('.tf-cal-day-add').click();
  await book('10:00');
  const events = day.locator('.tf-week-items > li');
  if (wide) {
    const body = await day.locator('.tf-week-body').boundingBox();
    const first = await events.first().boundingBox();
    if (!body || !first) throw Error('missing week grid');
    // Default program, 08:00–20:00: twelve equal hours.
    const hour = body.height / 12;
    expect(Math.abs(first.y - body.y - 2 * hour)).toBeLessThan(1.5);
    expect(Math.abs(first.height - (50 / 60) * hour)).toBeLessThan(1.5);
    await page.mouse.click(body.x + body.width / 2, body.y + 6.6 * hour);
    await expect(field(page, 'Ora de început')).toHaveValue('14:30');
    await book('');
    await expect(events).toHaveCount(2);
  } else {
    await expect(page.locator('.tf-week-axis')).toBeHidden();
    await expect(events.first()).toHaveCSS('position', 'static');
  }
  expect(await page.evaluate(() => document.querySelector('[style]'))).toBeNull();

  // Today: the next appointment leads the screen and opens its protocol.
  await page.getByRole('link', { name: 'Astăzi', exact: true }).click();
  await expect(page.getByRole('link', { name: 'TW1' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Bibliotecă', exact: true }).click();
  await page.locator('a.tf-binder').click();
  await expect(page.getByRole('tab')).toHaveText(['Rezumat', 'Ședințe', 'Plan', 'Mai multe']);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    // Polled, because the dossier settles from its opening tilt first.
    await expect
      .poll(() =>
        page
          .getByRole('tab')
          .evaluateAll(
            (tabs) => new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top))).size,
          ),
      )
      .toBe(1);
  }
  await more(page, 'Date generale');
  await expect(field(page, 'Cod client')).toHaveValue('TW1');
});

test('phones start at the first question while paper keeps the whole ACCPI header', async ({
  page,
}) => {
  await onboard(page);
  await createClient(page, 'AH2');
  await button(page, '+ Ședință nouă').click();
  await expect(q1(page)).toBeVisible();
  const toggle = page.locator('.tf-accpi-toggle');
  const banner = page.locator('.tf-accpi-banner');
  const meta = page.locator('.tf-accpi-meta');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toContainText('AH2');
  await expect(toggle).toContainText('Ședința 1');
  await expect(banner).toBeHidden();
  await expect(meta).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(toggle).toBeHidden();
  await expect(banner).toBeVisible();
  await expect(meta).toBeVisible();
  await expect(page.getByRole('heading', { name: /PROTOCOL DE ȘEDINȚĂ/i })).toBeInViewport();
  await page.emulateMedia({ media: 'screen' });
  await toggle.click();
  await expect(banner).toBeVisible();
  await expect(meta).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 844 });
  await expect(toggle).toBeHidden();
  await expect(banner).toBeVisible();
});

test('no tap is lost while the previous screen is still moving away', async ({ page }, info) => {
  test.slow();
  await onboard(page);
  if (info.project.name.startsWith('chromium')) {
    const devtools = await page.context().newCDPSession(page);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  const screens = ['Astăzi', 'Calendar', 'Bibliotecă', 'Rapoarte'];
  const spots: { link: Locator; x: number; y: number }[] = [];
  for (const name of screens) {
    const link = page.getByRole('link', { name, exact: true });
    const box = await link.boundingBox();
    if (!box) throw Error('missing navigation');
    spots.push({ link, x: box.x + box.width / 2, y: box.y + box.height / 2 });
  }
  // Raw input: a locator would politely wait for the movement to end.
  const tap = (spot: { x: number; y: number }) =>
    info.project.use.hasTouch
      ? page.touchscreen.tap(spot.x, spot.y)
      : page.mouse.click(spot.x, spot.y);
  for (let turn = 0; turn < 18; turn++) {
    const first = spots[turn % 4];
    const last = spots[(turn + 1 + (turn % 3)) % 4];
    if (!first || !last) throw Error('missing navigation');
    await tap(first);
    await page.waitForTimeout((turn * 37) % 260);
    await tap(last);
    await expect(last.link).toHaveAttribute('aria-current', 'page');
    // Longer than a double tap, so that the next turn starts clean.
    await page.waitForTimeout(450);
  }
});
