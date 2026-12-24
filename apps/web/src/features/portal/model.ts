import { z } from 'zod';
import {
  B64u32,
  hasValidAnswers,
  IsoDateSchema,
  LocalTimeSchema,
  QUESTION_SCALES,
  type QuestionScale,
} from '@terafolio/shared';

/** What a patient can be asked to fill in alone, always in this order. */
export const PORTAL_SCALES = QUESTION_SCALES;
export type PortalScale = QuestionScale;
const once = (scales: readonly PortalScale[]) => new Set(scales).size === scales.length;
const visit = z
  .object({
    key: B64u32,
    date: IsoDateSchema,
    time: LocalTimeSchema,
    duration: z.number().int().min(10).max(240),
    confirmed: z.boolean(),
  })
  .strict();
const time = z.object({ date: IsoDateSchema, time: LocalTimeSchema }).strict();
export type OfferedTime = z.infer<typeof time>;
export const sameTime = (a?: OfferedTime | null, b?: OfferedTime | null) =>
  a?.date === b?.date && a?.time === b?.time;
export const MAX_TIMES = 12;
const sheet = z
  .object({ title: z.string().min(1).max(90), body: z.string().min(1).max(16000) })
  .strict();
export const PublishedPage = z
  .object({
    visits: z.array(visit).max(12),
    worksheet: sheet.nullable(),
    message: z.string().max(1200),
    publishedAt: z.string().datetime(),
    /** Left out when nothing is asked, so older pages stay as they are. */
    scales: z.array(z.enum(PORTAL_SCALES)).min(1).refine(once).optional(),
    /** Free times the patient may ask for. None of them is booked by being offered. */
    times: z
      .object({
        duration: z.number().int().min(10).max(240),
        slots: z
          .array(time)
          .min(1)
          .max(MAX_TIMES)
          .refine((list) => new Set(list.map((s) => s.date + s.time)).size === list.length),
      })
      .strict()
      .optional(),
  })
  .strict();
export type PublishedPage = z.infer<typeof PublishedPage>;
const filled = z
  .object({
    scale: z.enum(PORTAL_SCALES),
    /** The points of each question, as in the dossier. */
    answers: z.array(z.number().int().min(0).max(5)),
    difficulty: z.number().int().min(0).max(3).nullable(),
    /** When these answers were first sent. A later reply that keeps them keeps this too. */
    at: z.string().datetime(),
  })
  .strict()
  .refine(
    ({ scale, answers, difficulty }) =>
      hasValidAnswers(scale, answers) && (scale === 'phq9' || difficulty === null),
  );
export type FilledScale = z.infer<typeof filled>;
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
    scales: z
      .array(filled)
      .min(1)
      .refine((list) => once(list.map((item) => item.scale)))
      .optional(),
    /** The one offered time this patient would like. */
    request: time.optional(),
  })
  .strict();
export type PatientReply = z.infer<typeof PatientReply>;
export interface PatientSession {
  page: PublishedPage;
  reply: PatientReply | null;
  revision: number;
  expiresAt: string;
}
