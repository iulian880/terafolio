import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { t } from './ro';

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8');

describe('brand', () => {
  it('names the app Terafolio', () => {
    expect(t.app.name).toBe('Terafolio');
  });

  it('uses Terafolio in the page title, manifest and icon', () => {
    expect(read('../../index.html')).toContain('<title>Terafolio</title>');
    const vite = read('../../vite.config.ts');
    expect(vite).toContain("name: 'Terafolio'");
    expect(vite).toContain("short_name: 'Terafolio'");
    expect(read('../../public/icons/icon.svg')).toContain('aria-label="Terafolio"');
  });

  it('describes the app for link previews', () => {
    const html = read('../../index.html');
    expect(html).toContain('<html lang="ro"');
    const meta = (attr: string, key: string) =>
      new RegExp(`<meta\\s+${attr}="${key}"\\s+content="([^"]+)"`).exec(html)?.[1];
    expect(meta('name', 'description')).toContain('psihoterapeuți');
    expect(meta('property', 'og:title')).toMatch(/^Terafolio/);
    expect(meta('property', 'og:description')).toBe(meta('name', 'description'));
    expect(meta('property', 'og:locale')).toBe('ro_RO');
  });

  it('no longer shows the old name in any text', () => {
    expect(JSON.stringify(t)).not.toContain('Dosare clienți');
  });
});
