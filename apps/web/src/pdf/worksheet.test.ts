import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { pageCommands, placedTexts } from '../test-pdf';
import { registerPdfFonts } from './fonts';
import { buildWorksheet } from './worksheet';

it('prints the page number on every page', async () => {
  registerPdfFonts({
    regular: resolve('src/pdf/fonts/SourceSans3-Regular.ttf'),
    bold: resolve('src/pdf/fonts/SourceSans3-Bold.ttf'),
    mono: resolve('src/pdf/fonts/SourceCodePro-Regular.ttf'),
  });
  const pages = await pageCommands(
    await buildWorksheet('Jurnal', 'Ce am observat?\n\n\n'.repeat(30), ''),
  );
  expect(pages.length).toBeGreaterThan(1);
  for (const page of pages) {
    // Without a practice name in the header, only the page number is set in 10 pt.
    const [number, ...others] = placedTexts(page).filter((text) => text.size === 10);
    expect(others).toEqual([]);
    expect(number?.top).toBeGreaterThan(780);
    expect(number?.top).toBeLessThan(842);
  }
});
