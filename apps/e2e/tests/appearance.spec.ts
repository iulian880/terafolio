import { test, expect } from '../fixtures/csp';
import { field, onboard, settings, submit, synced } from '../fixtures/flow';

// Let the engine resolve color-mix(), including its sRGB conversion, before measuring.
function contrastIssues() {
  const values = getComputedStyle(document.documentElement);
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('Cannot sample CSS colors');
  const luminance = (key: string) => {
    const color = values.getPropertyValue('--color-' + key).trim();
    if (!CSS.supports('color', color)) throw Error('Missing color ' + key);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return 0.2126 * channel(r / 255) + 0.7152 * channel(g / 255) + 0.0722 * channel(b / 255);
  };
  const issues: string[] = [];
  const pair = (text: string, background: string, minimum = 4.5) => {
    const a = luminance(text),
      b = luminance(background);
    const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (contrast < minimum) issues.push(text + '/' + background + ' ' + contrast.toFixed(2));
  };
  for (const paper of ['bg', 'surface', 'surface-alt']) {
    pair('ink', paper);
    pair('ink-muted', paper);
    pair('primary', paper);
    pair('focus', paper, 3);
  }
  pair('control-border', 'surface', 3);
  pair('rail-muted', 'rail');
  pair('rail-text', 'rail-hover');
  pair('primary-contrast', 'primary');
  pair('primary-contrast', 'primary-hover');
  pair('primary', 'primary-soft');
  pair('selection-ink', 'selection-bg');
  return issues;
}

/** Contrast of the current page's link in the sidebar, over every translucent layer behind it. */
function currentLinkContrast() {
  const link = document.querySelector('.tf-rail-link[aria-current="page"]');
  const rail = document.querySelector('.tf-rail');
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!link || !rail || !ctx) throw Error('Missing sidebar');
  const paint = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return 0.2126 * channel(r / 255) + 0.7152 * channel(g / 255) + 0.0722 * channel(b / 255);
  };
  paint(getComputedStyle(rail).getPropertyValue('--color-rail').trim());
  // The marker that slides between the links is painted on ::before.
  const back = paint(getComputedStyle(link, '::before').backgroundColor);
  const text = paint(getComputedStyle(link).color);
  return (Math.max(back, text) + 0.05) / (Math.min(back, text) + 0.05);
}

test('independent colors and designs, system mode, synced appearance after reload', async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await onboard(page);
  await settings(page, 'Aspect');
  const root = page.locator('html');
  const radio = (name: string) => page.getByRole('radio', { name, exact: true });
  await expect(radio('Sistem')).toBeChecked();
  await expect(radio('Pădure')).toBeChecked();
  await expect(radio('Atelier')).toBeChecked();
  if (isMobile) await page.setViewportSize({ width: 320, height: 680 });
  for (const mode of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: mode });
    await expect(root).toHaveAttribute('data-theme', mode);
    const rails = new Set<string>();
    for (const name of [
      'Pădure',
      'Trandafir',
      'Lavandă',
      'Piersică',
      'Salvie',
      'Ocean',
      'Grafit',
      'Prună',
      'Auroră',
      'Apus',
      'Miezul nopții',
      'Chihlimbar',
    ]) {
      await radio(name).check();
      const rail = await root.evaluate((el) =>
        getComputedStyle(el).getPropertyValue('--color-rail').trim(),
      );
      rails.add(rail);
      await expect(page.locator('meta[name=theme-color]')).toHaveAttribute('content', rail);
      expect.soft(await page.evaluate(contrastIssues), name + ' ' + mode).toEqual([]);
      for (const style of ['Atelier', 'Studio', 'Petale']) {
        await radio(style).check();
        await expect(radio(name)).toBeChecked();
        expect(await root.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        if (!isMobile)
          await expect
            .poll(() => page.evaluate(currentLinkContrast), { message: name + ' ' + style })
            .toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(rails.size).toBe(12);
  }
  await radio('Luminos').check();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await radio('Trandafir').focus();
  await page.keyboard.press('ArrowRight');
  await expect(radio('Lavandă')).toBeChecked();
  await synced(page);
  await page.reload();
  await field(page, 'PIN de deblocare').fill('124678');
  await submit(page);
  await settings(page, 'Aspect');
  await expect(radio('Lavandă')).toBeChecked();
  await expect(radio('Petale')).toBeChecked();
  await expect(radio('Luminos')).toBeChecked();
  if (isMobile) await page.setViewportSize({ width: 812, height: 375 });
  await page.getByRole('button', { name: 'Revino la aspectul inițial' }).click();
  await expect(radio('Pădure')).toBeChecked();
  await expect(radio('Atelier')).toBeChecked();
  await expect(radio('Luminos')).toBeChecked();
  await synced(page);
});
