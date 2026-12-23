import { z } from 'zod';
import { IsoDateSchema } from './client.js';

/**
 * A receipt for a cash payment. Once issued it is never edited or deleted, only cancelled, and
 * it keeps the details of the practice as they were on that day.
 */
export const ReceiptDataSchema = z.object({
  series: z.string().regex(/^[A-Z0-9]{1,8}$/),
  number: z.number().int().min(1),
  date: IsoDateSchema,
  amount: z.number().int().min(1).max(100000),
  payer: z.string().trim().min(1).max(120),
  purpose: z.string().trim().min(1).max(160),
  issuer: z.object({
    name: z.string().min(1).max(120),
    taxId: z.string().min(1).max(40),
    address: z.string().min(1).max(200),
    licence: z.string().max(120),
    cashier: z.string().max(120),
  }),
  clientId: z.string().uuid(),
  sessionId: z.string().uuid(),
  cancelledOn: IsoDateSchema.nullable(),
});
export type ReceiptData = z.infer<typeof ReceiptDataSchema>;

export const receiptLabel = ({ series, number }: Pick<ReceiptData, 'series' | 'number'>) =>
  `${series} ${String(number).padStart(4, '0')}`;

const ONES = ['', 'unu', 'doi', 'trei', 'patru', 'cinci', 'șase', 'șapte', 'opt', 'nouă', 'zece'];
const TEENS = [
  'zece',
  'unsprezece',
  'doisprezece',
  'treisprezece',
  'paisprezece',
  'cincisprezece',
  'șaisprezece',
  'șaptesprezece',
  'optsprezece',
  'nouăsprezece',
];
const FEMININE: Record<number, string> = { 1: 'una', 2: 'două' };
const TENS: Record<number, string> = { 6: 'șaizeci' };

/** 1–999. Thousands are feminine: „două mii”, „douăsprezece mii”. */
function group(n: number, feminine: boolean): string {
  const one = (d: number) => (feminine && FEMININE[d]) || (ONES[d] ?? '');
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const words: string[] = [];
  if (hundreds)
    words.push(hundreds === 1 ? 'o sută' : (FEMININE[hundreds] ?? ONES[hundreds]) + ' sute');
  if (rest >= 20) {
    const tens = Math.floor(rest / 10);
    words.push(TENS[tens] ?? (FEMININE[tens] ?? ONES[tens]) + 'zeci');
    if (rest % 10) words.push('și', one(rest % 10));
  } else if (rest >= 10)
    words.push(feminine && rest === 12 ? 'douăsprezece' : (TEENS[rest - 10] ?? ''));
  else if (rest) words.push(one(rest));
  return words.join(' ');
}
/** „douăzeci de lei”, but „nouăsprezece lei” and „o sută unu lei”. */
const linked = (n: number) => (n % 100 === 0 || n % 100 >= 20 ? ' de ' : ' ');

/** The amount in words, as a receipt needs it. Whole lei, from 1 to 999 999. */
export function leiInWords(amount: number): string {
  if (!Number.isInteger(amount) || amount < 1 || amount > 999999) throw RangeError('amount');
  if (amount === 1) return 'un leu';
  const thousands = Math.floor(amount / 1000);
  const rest = amount % 1000;
  const words =
    thousands === 1
      ? ['o mie']
      : thousands
        ? [group(thousands, true) + linked(thousands) + 'mii']
        : [];
  if (rest) words.push(group(rest, false));
  return words.join(' ') + linked(amount) + 'lei';
}
