import { resolve } from 'node:path';
import { it, expect } from 'vitest';
import { registerPdfFonts } from './fonts';
import { buildRecoveryKitPdf } from './recovery-kit-pdf';
it('embeds Romanian fonts in recovery PDF', async () => {
  registerPdfFonts({
    regular: resolve('src/pdf/fonts/SourceSans3-Regular.ttf'),
    bold: resolve('src/pdf/fonts/SourceSans3-Bold.ttf'),
  });
  const blob = await buildRecoveryKitPdf({
    email: 'ana@example.com',
    display: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789',
    createdAt: new Date('2026-12-13'),
  });
  const pdf = new TextDecoder('latin1').decode(await blob.arrayBuffer());
  expect(pdf.startsWith('%PDF-')).toBe(true);
  expect(pdf).toMatch(/\/FontFile2/);
});
