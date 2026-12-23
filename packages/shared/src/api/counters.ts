import { z } from 'zod';

export const COUNTER_NAMES = ['client', 'protocol', 'receipt'] as const;
export const CounterNameSchema = z.enum(COUNTER_NAMES);
export type CounterName = z.infer<typeof CounterNameSchema>;

export const CounterNextResponse = z.object({
  allocationId: z.string().uuid().optional(),
  value: z.number().int().min(1),
});
export type CounterNextResponse = z.infer<typeof CounterNextResponse>;

export const CounterReleaseBody = z.object({
  value: z.number().int().min(1).max(2147483647),
  allocationId: z.string().uuid(),
});
export type CounterReleaseBody = z.infer<typeof CounterReleaseBody>;

export const CounterReleaseResponse = z.object({
  released: z.boolean(),
  value: z.number().int().min(0),
});
export type CounterReleaseResponse = z.infer<typeof CounterReleaseResponse>;

/** Raises a counter to at least `atLeast` (never lowers it), e.g. after restoring a backup. */
export const CounterEnsureBody = z.object({
  atLeast: z.number().int().min(1).max(2147483647),
});
export type CounterEnsureBody = z.infer<typeof CounterEnsureBody>;

export const CounterEnsureResponse = z.object({
  value: z.number().int().min(1),
});
export type CounterEnsureResponse = z.infer<typeof CounterEnsureResponse>;
