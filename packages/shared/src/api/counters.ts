import { z } from 'zod';

export const COUNTER_NAMES = ['client', 'protocol'] as const;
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
