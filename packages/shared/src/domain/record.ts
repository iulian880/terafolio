import { z } from 'zod';
import type { AppointmentData } from './appointment.js';
import type { ClientData } from './client.js';
import type { DocumentData } from './document.js';
import type { ProfileData } from './profile.js';
import type { ReceiptData } from './receipt.js';
import type { ScaleResultData } from './scale.js';
import type { SessionData } from './session.js';

export const ENTITY_KINDS = [
  'profile',
  'client',
  'session',
  'appointment',
  'scale',
  'document',
  'receipt',
] as const;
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

export interface RecordPayload<D, K extends EntityKind = EntityKind> {
  kind: K;
  id: string;
  data: D;
  fields: Record<string, string>;
  conflicts: ConflictEntry[];
  deletedHlc: string | null;
  createdAt: number;
  updatedAt: number;
}

export type EntityDataMap = {
  profile: ProfileData;
  client: ClientData;
  session: SessionData;
  appointment: AppointmentData;
  scale: ScaleResultData;
  document: DocumentData;
  receipt: ReceiptData;
};

export type AnyRecordPayload =
  | RecordPayload<ProfileData, 'profile'>
  | RecordPayload<ClientData, 'client'>
  | RecordPayload<SessionData, 'session'>
  | RecordPayload<AppointmentData, 'appointment'>
  | RecordPayload<ScaleResultData, 'scale'>
  | RecordPayload<DocumentData, 'document'>
  | RecordPayload<ReceiptData, 'receipt'>;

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
  client: ['worksheet', 'notes', 'planGoals', 'planApproach', 'planEvolution', 'planFollowUp'],
  session: ['q1', 'q2', 'q3', 'q4', 'q5', 'noteDraft'],
  appointment: ['note'],
  scale: [],
  document: [],
  receipt: [],
};
