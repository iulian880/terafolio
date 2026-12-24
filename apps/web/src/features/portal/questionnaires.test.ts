import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CLIENT_DEFAULTS, uuid7 } from '@terafolio/shared';
import { localDb, wipeLocal } from '../../local/db';
import { selectScalesForClient, useEntities } from '../../local/entities';
import { saveQueue } from '../../local/save-queue';
import { deleteScaleResult } from '../../local/scales';
import { vault } from '../../local/vault';
import { PatientReply, PublishedPage, type FilledScale } from './model';
import { addToDossier, inDossier } from './results';

const at = '2026-12-21T22:30:00.000Z';
const page = { visits: [], worksheet: null, message: 'Bună ziua', publishedAt: at };
const reply = { answers: [], note: '', work: '', sentAt: at, publishedAt: at };
const phq9: FilledScale = {
  scale: 'phq9',
  answers: [2, 2, 1, 2, 1, 1, 1, 0, 1],
  difficulty: 2,
  at,
};
const gad7: FilledScale = { scale: 'gad7', answers: [0, 1, 2, 3, 0, 1, 2], difficulty: null, at };

describe('chestionarele din portal', () => {
  it('se cer cel mult o dată fiecare, iar paginile fără ele rămân valabile', () => {
    expect(PublishedPage.parse(page)).toEqual(page);
    const asked = { ...page, scales: ['phq9', 'gad7'] };
    expect(PublishedPage.parse(asked)).toEqual(asked);
    for (const scales of [[], ['stres10'], ['dass21'], ['phq9', 'phq9']])
      expect(PublishedPage.safeParse({ ...page, scales }).success).toBe(false);
  });

  it('se primesc numai întregi, cu răspunsuri din scala lor', () => {
    expect(PatientReply.parse(reply)).toEqual(reply);
    const full = { ...reply, scales: [phq9, gad7] };
    expect(PatientReply.parse(full)).toEqual(full);
    for (const scales of [
      [],
      [phq9, phq9],
      [{ ...phq9, answers: phq9.answers.slice(1) }],
      [{ ...phq9, answers: [...phq9.answers.slice(1), 4] }],
      [{ ...gad7, answers: phq9.answers }],
      [{ ...gad7, difficulty: 1 }],
      [{ ...gad7, score: 9 }],
      [{ ...gad7, scale: 'core10', answers: Array(10).fill(5) }],
      [{ ...gad7, scale: 'who5', answers: Array(5).fill(1), difficulty: 0 }],
    ])
      expect(PatientReply.safeParse({ ...reply, scales }).success).toBe(false);
  });
});

describe('orele propuse în portal', () => {
  const slot = { date: '2026-12-28', time: '10:00' };
  it('sunt între una și douăsprezece, fără dubluri', () => {
    const times = { duration: 50, slots: [slot] };
    expect(PublishedPage.parse({ ...page, times })).toEqual({ ...page, times });
    const many = Array.from({ length: 13 }, (_, i) => ({ ...slot, time: `10:${i + 10}` }));
    for (const slots of [[], [slot, slot], many, [{ ...slot, note: 'x' }]])
      expect(PublishedPage.safeParse({ ...page, times: { duration: 50, slots } }).success).toBe(
        false,
      );
    expect(PatientReply.parse({ ...reply, request: slot })).toEqual({ ...reply, request: slot });
    expect(PatientReply.safeParse({ ...reply, request: [slot] }).success).toBe(false);
  });
});

describe('răspunsurile la chestionare, în dosar', () => {
  let maria: string, andrei: string;
  const dossier = (code: string, number: number) =>
    useEntities.getState().create('client', uuid7(), {
      ...CLIENT_DEFAULTS,
      code,
      number,
      numberProvisional: false,
      startDate: '2026-01-01',
    }).id;
  const kept = (clientId = maria) => selectScalesForClient(useEntities.getState(), clientId);
  beforeEach(async () => {
    await vault.unlock({
      userId: 'questionnaires-test',
      dekRaw: crypto.getRandomValues(new Uint8Array(32)),
    });
    maria = dossier('MP', 1);
    andrei = dossier('AC', 2);
  });
  afterEach(async () => {
    await saveQueue.flush().catch(() => {});
    await vault.lock();
    await wipeLocal();
  });

  it('intră cu scorul și data la care au fost completate, la ora României', async () => {
    expect(inDossier(useEntities.getState(), maria, phq9)).toBe(false);
    await addToDossier(maria, phq9);
    await addToDossier(maria, gad7);
    expect(kept().map((row) => row.data)).toEqual(
      expect.arrayContaining([
        {
          clientId: maria,
          sessionId: null,
          scale: 'phq9',
          answers: phq9.answers,
          score: 11,
          difficulty: 2,
          date: '2026-12-22',
          source: 'portal',
        },
        expect.objectContaining({ scale: 'gad7', score: 9, difficulty: null, date: '2026-12-22' }),
      ]),
    );
    expect(inDossier(useEntities.getState(), maria, phq9)).toBe(true);
    expect(inDossier(useEntities.getState(), andrei, phq9)).toBe(false);
  });

  it('nu se dublează când sunt adăugate de două ori sau de pe două dispozitive', async () => {
    await Promise.all([addToDossier(maria, phq9), addToDossier(maria, phq9)]);
    const [first] = kept();
    expect(kept()).toHaveLength(1);
    expect(z.string().uuid().safeParse(first?.id).success).toBe(true);
    // The other device has its own clock and does not know this record yet.
    uuid7(Date.now() + 60_000);
    useEntities.setState((state) => {
      const records = new Map(state.records);
      records.delete(first?.id ?? '');
      return { records };
    });
    await addToDossier(maria, phq9);
    expect(kept().map((row) => row.id)).toEqual([first?.id]);
    await addToDossier(andrei, phq9);
    expect(kept(andrei)[0]?.id).not.toBe(first?.id);
  });

  it('pot fi adăugate din nou după o ștergere', async () => {
    await addToDossier(maria, gad7);
    await saveQueue.flush();
    const id = kept()[0]?.id ?? '';
    deleteScaleResult(id);
    await saveQueue.flush();
    expect(inDossier(useEntities.getState(), maria, gad7)).toBe(false);
    await addToDossier(maria, gad7);
    await saveQueue.flush();
    expect(kept()).toHaveLength(1);
    expect((await localDb.records.get(id))?.deleted).toBe(false);
  });

  it('recunosc o evaluare identică trecută deja de mână', async () => {
    useEntities.getState().create('scale', uuid7(), {
      clientId: maria,
      sessionId: null,
      scale: 'gad7',
      answers: gad7.answers,
      score: 9,
      difficulty: null,
      date: '2026-12-22',
    });
    expect(inDossier(useEntities.getState(), maria, gad7)).toBe(true);
    await addToDossier(maria, gad7);
    expect(kept()).toHaveLength(1);
  });
});
