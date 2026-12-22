import { readFile } from 'node:fs/promises';
import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import {
  button,
  createClient,
  field,
  onboard,
  submit,
  synced,
  calendarTool,
  more,
} from '../fixtures/flow';

async function swipe(page: Page, row: Locator, touch: boolean, vertical = false) {
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = await row.boundingBox();
  if (!box) throw Error('Missing appointment row');
  const x = box.x + box.width * 0.8;
  const y = box.y + box.height / 2;
  if (page.context().browser()?.browserType().name() === 'webkit') {
    await row.evaluate((el, v) => {
      if (v) window.scrollBy(0, 120);
      else el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' });
    }, vertical);
    return;
  }
  if (!touch) {
    await page.mouse.move(x, y);
    await page.mouse.wheel(vertical ? 0 : 160, vertical ? 135 : 0);
    return;
  }
  const input = await page.context().newCDPSession(page);
  try {
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) {
      await input.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x - i * (vertical ? 0.5 : 18), y: y - i * (vertical ? 16 : 0.5) }],
      });
    }
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await input.detach();
  }
}

test('named appointments: swipe targets a single date, respects vertical scrolling and keeps .ics anonymous', async ({
  page,
  isMobile,
}) => {
  await onboard(page);
  await createClient(page, 'PL1');
  const name = 'Ștefania Lupu';
  await more(page, 'Date generale');
  await field(page, 'Nume pacient').fill(name);
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await button(page, '+ Programare').first().click();
  await field(page, 'Client').selectOption({ label: name + ' · #001 · PL1' });
  await field(page, 'Recurență').selectOption('weekly');
  await button(page, 'Salvează').click();
  const rows = page.locator('.dc-agenda-item');
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText(name);
  await expect(rows.first()).toContainText('#001 · PL1');
  await button(page, 'Săptămână').click();
  await expect(page.locator('.dc-week-appt-btn').first()).toContainText(name);
  await button(page, 'Lună').click();
  await expect(rows.first()).toContainText(name);
  await button(page, 'Agendă').click();
  const dates = page.locator('.dc-agenda-day-title');
  await expect(dates).toHaveCount(5);
  const before = await dates.allTextContents();
  const target = rows.nth(1);
  const rail = target.locator('.dc-appt-swipe');
  const remove = target.getByRole('button', { name: 'Șterge programarea' });
  await swipe(page, rail, isMobile, true);
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await swipe(page, rail, isMobile);
  await expect(remove).toBeInViewport({ ratio: 0.98 });
  await expect(target.locator('.dc-appt-client strong')).toBeInViewport({ ratio: 0.98 });
  await expect(target.locator('.dc-appt-time')).toBeInViewport({ ratio: 0.98 });
  await target.locator('.dc-appt-client strong').click();
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await swipe(page, rail, isMobile);
  await expect(remove).toBeInViewport({ ratio: 0.98 });
  await remove.click();
  const confirm = page.getByRole('dialog');
  await expect(confirm).toContainText(name);
  await expect(confirm).toContainText('Celelalte date din serie');
  await confirm.getByRole('button', { name: 'Renunță' }).click();
  await expect(rows).toHaveCount(5);
  await expect.poll(() => rail.evaluate((el) => el.scrollLeft)).toBe(0);
  await swipe(page, rail, isMobile);
  await expect(remove).toBeInViewport({ ratio: 0.98 });
  await remove.click();
  await confirm.getByRole('button', { name: 'Șterge', exact: true }).click();
  const remaining = before.filter((_, i) => i !== 1);
  await expect(dates).toHaveText(remaining);
  const undo = page.getByRole('button', { name: 'Anulează', exact: true });
  await undo.click();
  await expect(dates).toHaveText(before);
  await swipe(page, rail, isMobile);
  await expect(remove).toBeInViewport({ ratio: 0.98 });
  await remove.click();
  await confirm.getByRole('button', { name: 'Șterge', exact: true }).click();
  await expect(dates).toHaveText(remaining);
  await expect(undo).toBeVisible();
  await expect(undo).toBeHidden({ timeout: 12_000 });
  await synced(page);
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await page.getByRole('link', { name: 'Calendar', exact: true }).click();
  await expect(dates).toHaveText(remaining);
  await synced(page);
  await calendarTool(page, 'Exportă .ics');
  await expect(page.getByRole('dialog')).toBeVisible();
  const download = page.waitForEvent('download');
  await button(page, 'Descarcă .ics').click();
  const ics = await readFile(await (await download).path(), 'utf8');
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(4);
  expect(ics).not.toContain('Lupu');
  expect(ics).not.toContain('PL1');
});
