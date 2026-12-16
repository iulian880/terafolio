import { z } from 'zod';

export const CLIENT_STATUSES = ['activ', 'pauza', 'incheiat'] as const;
export const ClientStatusSchema = z.enum(CLIENT_STATUSES);
export type ClientStatus = z.infer<typeof ClientStatusSchema>;

export const CLIENT_FREQUENCIES = ['saptamanal', 'bilunar', 'lunar', 'la_cerere'] as const;
export const ClientFrequencySchema = z.enum(CLIENT_FREQUENCIES);
export type ClientFrequency = z.infer<typeof ClientFrequencySchema>;

export const ClientCodeSchema = z.string().trim().toUpperCase().min(1).max(4);

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  dt.setUTCFullYear(year);
  return dt.getUTCFullYear() === year && dt.getUTCMonth() + 1 === month && dt.getUTCDate() === day;
}

export const IsoDateSchema = z
  .string()
  .regex(ISO_DATE_REGEX, 'Data trebuie să fie în format YYYY-MM-DD')
  .refine(isValidIsoCalendarDate, 'Dată calendaristică invalidă');

export const ClientDataSchema = z.object({
  number: z.number().int().min(1),
  numberProvisional: z.boolean(),
  code: ClientCodeSchema,
  displayName: z.string().max(100).optional(),
  status: ClientStatusSchema,
  pinned: z.boolean(),
  age: z.number().int().min(1).max(120).nullable(),
  startDate: IsoDateSchema,
  fee: z.number().int().min(0).max(100000),
  frequency: ClientFrequencySchema,
  reason: z.string().max(2000),
  notes: z.string().max(20000),
  planGoals: z.string().max(10000),
  planApproach: z.string().max(10000),
  planEvolution: z.string().max(10000),
  planFollowUp: z.string().max(10000),
  supervision: z.boolean(),
});
export type ClientData = z.infer<typeof ClientDataSchema>;

export const CLIENT_DEFAULTS = {
  status: 'activ' as const,
  pinned: false,
  age: null,
  fee: 0,
  frequency: 'saptamanal' as const,
  reason: '',
  notes: '',
  planGoals: '',
  planApproach: '',
  planEvolution: '',
  planFollowUp: '',
  supervision: false,
} satisfies Omit<ClientData, 'number' | 'numberProvisional' | 'code' | 'startDate'>;

export function formatDossierNumber(n: number): string {
  return `#${String(n).padStart(3, '0')}`;
}

export function formatClientLabel(n: number, code: string): string {
  return `${formatDossierNumber(n)} · ${code.trim().toUpperCase()}`;
}
