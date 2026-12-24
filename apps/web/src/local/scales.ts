import {
  ScaleResultDataSchema,
  scoreScale,
  uuid7,
  type ScaleKind,
  type ScaleResultData,
} from '@terafolio/shared';
import { selectClient, useEntities } from './entities';
import { todayIsoDate } from './numbering';
import { vault } from './vault';

export interface CreateScaleResultInput {
  /** Only for results that must have the same id on every device. */
  id?: string;
  clientId: string;
  sessionId?: string | null;
  scale: ScaleKind;
  answers: number[];
  difficulty?: number | null;
  date?: string;
  source?: ScaleResultData['source'];
}

export function createScaleResult(input: CreateScaleResultInput): string {
  if (!vault.isUnlocked()) throw Error('locked');
  if (!selectClient(useEntities.getState(), input.clientId)) {
    throw Error(`Client not found: ${input.clientId}`);
  }
  const score = scoreScale(input.scale, input.answers);
  const data = ScaleResultDataSchema.parse({
    clientId: input.clientId,
    sessionId: input.sessionId ?? null,
    scale: input.scale,
    answers: input.answers,
    score,
    difficulty: input.difficulty ?? null,
    date: input.date ?? todayIsoDate(),
    ...(input.source && { source: input.source }),
  });
  const id = input.id ?? uuid7();
  useEntities.getState().create('scale', id, data);
  return id;
}

export function deleteScaleResult(id: string): void {
  useEntities.getState().remove('scale', id);
}
