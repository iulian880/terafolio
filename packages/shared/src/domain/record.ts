import { z } from 'zod';

export const ENTITY_KINDS = ['profile'] as const;
export const EntityKindSchema = z.enum(ENTITY_KINDS);
export type EntityKind = z.infer<typeof EntityKindSchema>;

export interface ConflictEntry {
  field: string;
  value: unknown;
  hlc: string;
  detectedAt: number;
}

export const ConflictEntrySchema = z
  .object({
    field: z.string(),
    value: z.unknown(),
    hlc: z.string(),
    detectedAt: z.number(),
  })
  .transform((entry): ConflictEntry => ({
    field: entry.field,
    value: entry.value,
    hlc: entry.hlc,
    detectedAt: entry.detectedAt,
  }));

export interface RecordPayload<D> {
  kind: EntityKind;
  id: string;
  data: D;
  fields: Record<string, string>;
  conflicts: ConflictEntry[];
  deletedHlc: string | null;
  createdAt: number;
  updatedAt: number;
}

export function createRecordPayloadSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    kind: EntityKindSchema,
    id: z.string(),
    data: dataSchema,
    fields: z.record(z.string(), z.string()),
    conflicts: z.array(ConflictEntrySchema),
    deletedHlc: z.string().nullable(),
    createdAt: z.number(),
    updatedAt: z.number(),
  });
}

export const LONG_TEXT_FIELDS: Record<EntityKind, readonly string[]> = {
  profile: [],
};
