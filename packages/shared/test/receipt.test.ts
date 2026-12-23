import { describe, expect, it } from 'vitest';
import { leiInWords, receiptLabel, ReceiptDataSchema, uuid7 } from '../src/index.js';

describe('chitanțe', () => {
  it.each([
    [1, 'un leu'],
    [2, 'doi lei'],
    [12, 'doisprezece lei'],
    [19, 'nouăsprezece lei'],
    [20, 'douăzeci de lei'],
    [21, 'douăzeci și unu de lei'],
    [60, 'șaizeci de lei'],
    [100, 'o sută de lei'],
    [101, 'o sută unu lei'],
    [250, 'două sute cincizeci de lei'],
    [316, 'trei sute șaisprezece lei'],
    [1000, 'o mie de lei'],
    [1001, 'o mie unu lei'],
    [2002, 'două mii doi lei'],
    [12345, 'douăsprezece mii trei sute patruzeci și cinci de lei'],
    [21000, 'douăzeci și una de mii de lei'],
    [100000, 'o sută de mii de lei'],
  ])('scrie %i în litere', (amount, words) => expect(leiInWords(amount)).toBe(words));

  it('nu scrie o sumă care nu poate sta pe o chitanță', () => {
    for (const amount of [0, -5, 10.5, 1000000]) expect(() => leiInWords(amount)).toThrow();
  });

  it('cere datele cabinetului, plătitorul și o serie simplă', () => {
    const receipt = {
      series: 'TF',
      number: 7,
      date: '2026-12-23',
      amount: 250,
      payer: 'Maria Exemplu',
      purpose: 'Ședință',
      issuer: { name: 'Cabinet', taxId: '123', address: 'Cluj', licence: '', cashier: 'Ana' },
      clientId: uuid7(),
      sessionId: uuid7(),
      cancelledOn: null,
    };
    expect(ReceiptDataSchema.parse(receipt)).toEqual(receipt);
    expect(receiptLabel(receipt)).toBe('TF 0007');
    for (const wrong of [
      { payer: ' ' },
      { series: 'tf-1' },
      { number: 0 },
      { amount: 0 },
      { issuer: { ...receipt.issuer, taxId: '' } },
    ])
      expect(ReceiptDataSchema.safeParse({ ...receipt, ...wrong }).success).toBe(false);
  });
});
