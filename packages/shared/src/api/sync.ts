import { z } from 'zod';
import { EnvelopeSchema, isValidB64u } from '../envelope.js';

export const MAX_ENVELOPE_CT_LENGTH = 262144;

export const SyncEnvelopeSchema = EnvelopeSchema.extend({
  ct: z
    .string()
    .min(1)
    .max(MAX_ENVELOPE_CT_LENGTH)
    .refine((value) => isValidB64u(value), {
      message: 'Valoare base64url invalidă pentru ciphertext',
    }),
});
export type SyncEnvelope = z.infer<typeof SyncEnvelopeSchema>;

export const ChangeSchema = z
  .object({
    id: z.string().uuid(),
    baseSeq: z.number().int().min(0),
    envelope: SyncEnvelopeSchema.nullable(),
    deleted: z.boolean(),
  })
  .refine(
    (value) =>
      (value.deleted && value.envelope === null) || (!value.deleted && value.envelope !== null),
    {
      message: 'Plicul trebuie să fie null dacă și numai dacă înregistrarea este ștearsă',
      path: ['envelope'],
    },
  );
export type Change = z.infer<typeof ChangeSchema>;

export const PushBody = z.object({
  changes: z.array(ChangeSchema).min(1).max(200),
});
export type PushBody = z.infer<typeof PushBody>;

export const PushResultOkSchema = z.object({
  id: z.string().uuid(),
  status: z.literal('ok'),
  seq: z.number().int().min(0),
});
export type PushResultOk = z.infer<typeof PushResultOkSchema>;

export const PushResultConflictSchema = z.object({
  id: z.string().uuid(),
  status: z.literal('conflict'),
  current: z.object({
    seq: z.number().int().min(0),
    envelope: EnvelopeSchema.nullable(),
    deleted: z.boolean(),
  }),
});
export type PushResultConflict = z.infer<typeof PushResultConflictSchema>;

export const PushResultSchema = z.discriminatedUnion('status', [
  PushResultOkSchema,
  PushResultConflictSchema,
]);
export type PushResult = z.infer<typeof PushResultSchema>;

export const PushResponse = z.object({
  results: z.array(PushResultSchema),
});
export type PushResponse = z.infer<typeof PushResponse>;

function preprocessQueryNumber(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      return Number.NaN;
    }
    return Number(trimmed);
  }
  return value;
}

export const PullQuery = z.object({
  since: z.preprocess(preprocessQueryNumber, z.number().int().min(0)),
  limit: z.preprocess(
    (value) => (value === undefined ? undefined : preprocessQueryNumber(value)),
    z.number().int().min(1).max(1000).default(500),
  ),
});
export type PullQuery = z.infer<typeof PullQuery>;

export const PullRecordSchema = z.object({
  id: z.string().uuid(),
  seq: z.number().int().min(0),
  envelope: EnvelopeSchema.nullable(),
  deleted: z.boolean(),
});
export type PullRecord = z.infer<typeof PullRecordSchema>;

export const PullResponse = z.object({
  records: z.array(PullRecordSchema),
  lastSeq: z.number().int().min(0),
  hasMore: z.boolean(),
});
export type PullResponse = z.infer<typeof PullResponse>;
