import { z } from 'zod';
import { IsoDateSchema, LocalTimeSchema, B64u32 } from '@dc/shared';
const visit = z
  .object({
    key: B64u32,
    date: IsoDateSchema,
    time: LocalTimeSchema,
    duration: z.number().int().min(10).max(240),
    confirmed: z.boolean(),
  })
  .strict();
const sheet = z
  .object({ title: z.string().min(1).max(90), body: z.string().min(1).max(16000) })
  .strict();
export const PublishedPage = z
  .object({
    visits: z.array(visit).max(12),
    worksheet: sheet.nullable(),
    message: z.string().max(1200),
    publishedAt: z.string().datetime(),
  })
  .strict();
export type PublishedPage = z.infer<typeof PublishedPage>;
export const PatientReply = z
  .object({
    answers: z
      .array(
        z.object({ key: B64u32, status: z.enum(['confirmed', 'reschedule', 'cancel']) }).strict(),
      )
      .max(12),
    note: z.string().max(1000),
    work: z.string().max(4500),
    sentAt: z.string().datetime(),
    publishedAt: z.string().datetime(),
  })
  .strict();
export type PatientReply = z.infer<typeof PatientReply>;
export interface PatientSession {
  page: PublishedPage;
  reply: PatientReply | null;
  revision: number;
  expiresAt: string;
}
