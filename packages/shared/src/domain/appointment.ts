import { z } from 'zod';
import { IsoDateSchema } from './client.js';

export const APPOINTMENT_STATUSES = [
  'programata',
  'confirmata',
  'efectuata',
  'anulata',
  'neprezentare',
] as const;
export const AppointmentStatusSchema = z.enum(APPOINTMENT_STATUSES);
export type AppointmentStatus = z.infer<typeof AppointmentStatusSchema>;

export const RECURRENCE_FREQS = ['weekly', 'biweekly'] as const;
export const RecurrenceFreqSchema = z.enum(RECURRENCE_FREQS);
export type RecurrenceFreq = z.infer<typeof RecurrenceFreqSchema>;

export const DEFAULT_APPOINTMENT_TZ = 'Europe/Bucharest';

export const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const AppointmentSeriesSchema = z.object({
  freq: RecurrenceFreqSchema,
  until: IsoDateSchema.nullable(),
  count: z.number().int().min(1).max(260).nullable(),
});
export type AppointmentSeries = z.infer<typeof AppointmentSeriesSchema>;

export const AppointmentOverrideSchema = z.object({
  deleted: z.literal(true).optional(),
  status: AppointmentStatusSchema.optional(),
  date: IsoDateSchema.optional(),
  startTime: LocalTimeSchema.optional(),
  durationMin: z.number().int().min(10).max(240).optional(),
  note: z.string().max(5000).optional(),
  sessionId: z.string().uuid().nullable().optional(),
  hlc: z.string().min(1),
});
export type AppointmentOverride = z.infer<typeof AppointmentOverrideSchema>;

export const AppointmentDataSchema = z.object({
  clientId: z.string().uuid(),
  date: IsoDateSchema,
  startTime: LocalTimeSchema,
  tz: z.string().min(1).max(64).default(DEFAULT_APPOINTMENT_TZ),
  durationMin: z.number().int().min(10).max(240),
  status: AppointmentStatusSchema,
  note: z.string().max(5000),
  series: AppointmentSeriesSchema.nullable(),
  overrides: z.record(IsoDateSchema, AppointmentOverrideSchema),
  sessionId: z.string().uuid().nullable(),
  // Original date → the day and hour already announced to the client. A moved one asks again.
  reminders: z.record(IsoDateSchema, z.string().max(16)).optional(),
});
export type AppointmentData = z.infer<typeof AppointmentDataSchema>;
