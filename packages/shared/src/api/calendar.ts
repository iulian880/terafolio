import { z } from 'zod';
const instant = z.string().datetime({ precision: 3 });
const when = z
  .object({ start: instant, end: instant })
  .strict()
  .refine((v) => v.start < v.end);
const key = z.string().regex(/^[0-9a-f]{32}$/);
const etag = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[\x21-\x7e]+$/)
  .refine((v) => v !== '*');
const calendar = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[a-zA-Z0-9@._-]+$/);
const event = z.object({ key, etag, start: instant, end: instant }).strict();
const action = z.discriminatedUnion('op', [
  z.object({ op: z.literal('list'), from: instant, to: instant }).strict(),
  z
    .object({
      op: z.literal('put'),
      key,
      etag: etag.nullable(),
      start: instant,
      end: instant,
      clientCode: z
        .string()
        .trim()
        .min(1)
        .max(4)
        .refine((v) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(v)),
    })
    .strict(),
  z.object({ op: z.literal('delete'), key, etag }).strict(),
]);
const apple = {
  provider: z.literal('apple'),
  email: z.string().email().max(254),
  password: z.string().regex(/^[a-z]{4}(-[a-z]{4}){3}$/),
};
const google = { provider: z.literal('google'), refreshToken: z.string().min(10).max(4096) };
export const CalendarCommand = z.union([
  z.object({ ...apple, op: z.literal('connect') }).strict(),
  z.object({ ...apple, op: z.literal('sync'), calendar, action }).strict(),
  z
    .object({
      provider: z.literal('google'),
      op: z.literal('connect'),
      previousCalendar: calendar.optional(),
      code: z.string().min(1).max(4096),
      verifier: z.string().regex(/^[a-zA-Z0-9_-]{43,128}$/),
    })
    .strict(),
  z.object({ ...google, op: z.literal('sync'), calendar, action }).strict(),
  z.object({ ...google, op: z.literal('disconnect') }).strict(),
]);
export type CalendarCommand = z.infer<typeof CalendarCommand>;
export const CalendarReply = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('connected'),
      calendar,
      refreshToken: google.refreshToken.optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('list'),
      events: z.array(event).max(1500),
      busy: z.array(when).max(1500),
    })
    .strict(),
  z.object({ kind: z.literal('put'), event }).strict(),
  z.object({ kind: z.literal('deleted') }).strict(),
  z.object({ kind: z.literal('disconnected') }).strict(),
]);
export type CalendarReply = z.infer<typeof CalendarReply>;
export type CalendarAction = z.infer<typeof action>;
export type CalendarEvent = z.infer<typeof event>;
