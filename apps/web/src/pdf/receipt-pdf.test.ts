import { resolve } from 'node:path';
import type { ReceiptData } from '@terafolio/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { pageCommands, texts } from '../test-pdf';
import { registerPdfFonts } from './fonts';
import { buildReceiptPdf, receiptDocument } from './receipt-pdf';

const receipt: ReceiptData = {
  series: 'TF',
  number: 7,
  date: '2026-12-23',
  amount: 250,
  payer: 'Ștefania Țăranu',
  purpose: 'Ședință de psihoterapie din 23.12.2026',
  issuer: {
    name: 'Cabinet Individual de Psihologie Pop Ioana',
    taxId: '12345678',
    address: 'Str. Lalelelor nr. 3, Cluj-Napoca',
    licence: '01234',
    cashier: 'Ioana Pop',
  },
  clientId: '01942f3e-0000-7000-8000-000000000001',
  sessionId: '01942f3e-0000-7000-8000-000000000002',
  cancelledOn: null,
};

beforeAll(() =>
  registerPdfFonts({
    regular: resolve('src/pdf/fonts/SourceSans3-Regular.ttf'),
    bold: resolve('src/pdf/fonts/SourceSans3-Bold.ttf'),
    mono: resolve('src/pdf/fonts/SourceCodePro-Regular.ttf'),
  }),
);

describe('PDF-ul chitanței', () => {
  it('are două exemplare identice, cu tot ce cere o chitanță', () => {
    const all = texts(receiptDocument(receipt)).join('\n');
    for (const expected of [
      receipt.issuer.name,
      '12345678',
      receipt.issuer.address,
      'TF 0007',
      '23.12.2026',
      receipt.payer,
      '250 lei',
      'două sute cincizeci de lei',
      receipt.purpose,
      'Ioana Pop',
    ])
      expect(all.split(expected).length - 1, expected).toBeGreaterThanOrEqual(2);
    expect(all).toContain('Exemplarul plătitorului');
    expect(all).toContain('Exemplarul cabinetului');
    expect(all).not.toContain('ANULATĂ');
  });

  it('marchează o chitanță anulată', () => {
    const all = texts(receiptDocument({ ...receipt, cancelledOn: '2026-12-24' })).join('\n');
    expect(all.split('ANULATĂ').length - 1).toBe(2);
  });

  it('încape pe o pagină chiar și cu textele cele mai lungi', async () => {
    const long = (n: number) => 'Lorem ipsum '.repeat(20).slice(0, n - 1) + 'X';
    const blob = await buildReceiptPdf({
      ...receipt,
      cancelledOn: '2026-12-24',
      amount: 77777,
      payer: long(120),
      purpose: long(160),
      issuer: {
        name: long(120),
        taxId: long(40),
        address: long(200),
        licence: long(120),
        cashier: long(120),
      },
    });
    expect(await pageCommands(blob)).toHaveLength(1);
  });
});
