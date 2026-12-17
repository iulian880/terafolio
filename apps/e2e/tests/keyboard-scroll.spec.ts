import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/csp';
import { button, createClient, onboard } from '../fixtures/flow';

// Desktop browser engines have no system keyboard. Model the visible area
// changing independently of the page, as it does when typing on a phone.
function resizeVisibleArea(page: Page, covered: number, scale = 1) {
  return page.evaluate(
    async ({ covered, scale }) => {
      const viewport = window.visualViewport;
      if (!viewport) throw Error('Missing VisualViewport');
      Object.defineProperties(viewport, {
        height: { configurable: true, value: (window.innerHeight - covered) / scale },
        scale: { configurable: true, value: scale },
      });
      viewport.dispatchEvent(new Event('resize'));
      await new Promise<void>((ready) =>
        requestAnimationFrame(() => requestAnimationFrame(() => ready())),
      );
    },
    { covered, scale },
  );
}

test('scrolling a protocol with the keyboard open keeps the writing area clear', async ({
  page,
  isMobile,
}) => {
  await onboard(page);
  await createClient(page, 'KP');
  await button(page, '+ Ședință nouă').click();
  const nav = page.getByTestId(isMobile ? 'mobile-bottom-nav' : 'desktop-sidebar');
  const fields = page.getByRole('article').locator('textarea');
  const note = fields.nth(1);
  await note.fill('În lucru');
  await expect(nav).toBeVisible();
  await resizeVisibleArea(page, 60);
  await expect(nav).toBeVisible();
  await resizeVisibleArea(page, 0, 2);
  await expect(nav).toBeVisible();
  await resizeVisibleArea(page, 330);
  await note.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(note).toBeInViewport();
  await expect(note).toBeFocused();
  await expect(nav).toBeVisible({ visible: !isMobile });
  await fields.nth(2).focus();
  await expect(nav).toBeVisible({ visible: !isMobile });
  await expect(note).toHaveValue('În lucru');
  await resizeVisibleArea(page, 0);
  await expect(nav).toBeVisible();
  await expect(fields.nth(2)).toBeFocused();
  await resizeVisibleArea(page, 330);
  await expect(nav).toBeVisible({ visible: !isMobile });
  await fields.nth(2).blur();
  await expect(nav).toBeVisible();
  await resizeVisibleArea(page, 0);
  await expect(note).toHaveValue('În lucru');
});
