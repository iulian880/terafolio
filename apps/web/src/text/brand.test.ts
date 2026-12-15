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

  it('no longer shows the old name in any text', () => {
    expect(JSON.stringify(t)).not.toContain('Dosare clienți');
  });
});
