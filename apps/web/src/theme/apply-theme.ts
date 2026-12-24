import {
  DEFAULT_DESIGN,
  DEFAULT_PALETTE,
  type Design,
  type Palette,
  type Theme,
} from '@terafolio/shared';

export function applyTheme(
  theme: Theme,
  palette: Palette = DEFAULT_PALETTE,
  design: Design = DEFAULT_DESIGN,
  systemDark = false,
) {
  const root = document.documentElement;
  root.dataset.theme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
  root.dataset.palette = palette;
  root.dataset.design = design;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    const rail = getComputedStyle(root).getPropertyValue('--color-rail').trim();
    if (rail) meta.setAttribute('content', rail);
  }
}
