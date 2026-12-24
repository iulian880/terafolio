import { utf8 } from '@terafolio/shared';
import { selectScalesForClient, useEntities, type EntitiesState } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { createScaleResult } from '../../local/scales';
import type { FilledScale } from './model';

/** The day in Romania when the patient sent these answers. */
export const dateOf = ({ at }: FilledScale) => todayIsoDate(new Date(at));

/** The same answers, on the same day, no matter how they got into the dossier. */
export function inDossier(state: EntitiesState, clientId: string, filled: FilledScale) {
  const date = dateOf(filled);
  return selectScalesForClient(state, clientId).some(
    ({ data }) =>
      data.scale === filled.scale &&
      data.date === date &&
      data.difficulty === filled.difficulty &&
      data.answers.every((value, index) => value === filled.answers[index]),
  );
}

/** Two devices that accept the same answers offline must end up with one result, not two. */
async function sharedId(clientId: string, { scale, at }: FilledScale) {
  const source = utf8(['tf/scale/v1', clientId, scale, at].join('/'));
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(source));
  const hex = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
  // A UUID v7 for the moment the answers were sent, with the digest in place of the random bits.
  const time = Math.max(0, Date.parse(at)).toString(16).padStart(12, '0');
  const variant = '89ab'.charAt(parseInt(hex.charAt(3), 16) & 3);
  return [
    time.slice(0, 8),
    time.slice(8),
    '7' + hex.slice(0, 3),
    variant + hex.slice(4, 7),
    hex.slice(7, 19),
  ].join('-');
}

/** Only when the therapist asks for it: what a patient sends never writes in a dossier by itself. */
export async function addToDossier(clientId: string, filled: FilledScale) {
  const id = await sharedId(clientId, filled);
  if (inDossier(useEntities.getState(), clientId, filled)) return;
  createScaleResult({
    id,
    clientId,
    scale: filled.scale,
    answers: filled.answers,
    difficulty: filled.difficulty,
    date: dateOf(filled),
    source: 'portal',
  });
}
