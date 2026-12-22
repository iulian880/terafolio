import { z } from 'zod';
import { IsoDateSchema } from './client.js';

export const SCALE_KINDS = ['phq9', 'gad7', 'stres10'] as const;
export const ScaleKindSchema = z.enum(SCALE_KINDS);
export type ScaleKind = z.infer<typeof ScaleKindSchema>;

export const SCALE_SEVERITIES = [
  'minima',
  'usoara',
  'moderata',
  'moderat_severa',
  'severa',
] as const;
export const ScaleSeveritySchema = z.enum(SCALE_SEVERITIES);
export type ScaleSeverity = z.infer<typeof ScaleSeveritySchema>;

export const PFIZER_SCALE_LICENSE =
  'Conceput de dr. Robert L. Spitzer, dr. Janet B.W. Williams, dr. Kurt Kroenke și colegii acestora, pe baza unui grant educațional din partea Pfizer Inc. Nu este necesară permisiunea acestora pentru a reproduce, traduce, afișa sau distribui prezentul document.' as const;

export const PHQ_GAD_ANSWER_OPTIONS = [
  'Deloc',
  'Câteva zile',
  'Peste jumătate din zile',
  'Aproape zilnic',
] as const;

export const PHQ9_TITLE =
  'CHESTIONAR PRIVIND STAREA DE SĂNĂTATE A PACIENTULUI-9 (PHQ-9)' as const;

export const PHQ9_INSTRUCTION =
  'În ultimele 2 săptămâni, cât de des v-a deranjat oricare dintre următoarele probleme?' as const;

export const PHQ9_ITEMS = [
  'Interesul sau plăcerea limitate de a face diverse lucruri',
  'Sentimentul de tristețe, deprimare sau deznădăjduire',
  'Dificultăți de adormire sau de continuitate a somnului ori somnul prea îndelungat',
  'Senzația de oboseală sau lipsă de energie',
  'Apetit redus sau alimentare excesivă',
  'Sentimente negative la adresa dvs. — sau că sunteți un (o) ratat(ă) sau că v-ați dezamăgit, pe dvs. sau familia dvs.',
  'Dificultăți de concentrare asupra unor lucruri precum cititul ziarului sau uitatul la televizor',
  'Mișcarea sau vorbitul atât de lente încât alte persoane ar fi putut remarca? Sau contrariul — o stare de neliniște sau agitație excesivă, care v-a făcut să vă mișcați mult mai mult decât de obicei',
  'Gânduri că v-ar fi mai bine mort sau gândul de a vă face vreun rău',
] as const;

export const PHQ9_DIFFICULTY_QUESTION =
  'Dacă ați bifat oricare din aceste probleme, cât de mult v-au îngreunat ele munca, rezolvarea treburilor de acasă sau buna înțelegere cu ceilalți?' as const;

export const PHQ9_DIFFICULTY_OPTIONS = [
  'Deloc',
  'Oarecum',
  'Foarte mult',
  'Extrem de mult',
] as const;

export const GAD7_TITLE = 'GAD-7' as const;

export const GAD7_INSTRUCTION =
  'În ultimele 2 săptămâni, cât de des v-au deranjat următoarele probleme?' as const;

export const GAD7_ITEMS = [
  'Sentimentul de nervozitate, anxietate sau tensiune',
  'Incapacitatea de a vă opri sau controla îngrijorarea',
  'Îngrijorarea excesivă pentru diverse lucruri',
  'Dificultăți de relaxare',
  'O neliniște excesivă, din cauza căreia v-a fost dificil să stați liniștit',
  'Apariția ușoară a enervării sau iritabilității',
  'Un sentiment de teamă ca și cum s-ar putea întâmpla ceva groaznic',
] as const;

export const STRES10_TITLE = 'Nivel stres (1–10)' as const;

export const STRES10_QUESTION = 'Cât de stresat(ă) te-ai simțit în ultima săptămână?' as const;

export function scoreScale(scale: ScaleKind, answers: readonly number[]): number {
  if (scale === 'stres10') {
    return answers[0] ?? 0;
  }
  let sum = 0;
  for (const value of answers) {
    sum += value;
  }
  return sum;
}

export function scaleSeverity(scale: ScaleKind, score: number): ScaleSeverity | null {
  if (scale === 'stres10') {
    return null;
  }
  if (scale === 'phq9') {
    if (score <= 4) return 'minima';
    if (score <= 9) return 'usoara';
    if (score <= 14) return 'moderata';
    if (score <= 19) return 'moderat_severa';
    return 'severa';
  }
  if (score <= 4) return 'minima';
  if (score <= 9) return 'usoara';
  if (score <= 14) return 'moderata';
  return 'severa';
}

export const ScaleResultDataSchema = z
  .object({
    clientId: z.string().uuid(),
    sessionId: z.string().uuid().nullable(),
    scale: ScaleKindSchema,
    answers: z.array(z.number().int()),
    score: z.number().int().min(0).max(27),
    difficulty: z.number().int().min(0).max(3).nullable(),
    date: IsoDateSchema,
    /** Filled in by the patient alone, in the portal. */
    source: z.literal('portal').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.scale === 'phq9') {
      if (data.answers.length !== 9) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['answers'],
          message: 'PHQ-9 necesită exact 9 răspunsuri',
        });
        return;
      }
      for (let i = 0; i < data.answers.length; i++) {
        const value = data.answers[i] ?? -1;
        if (value < 0 || value > 3) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['answers', i],
            message: 'Fiecare răspuns PHQ-9 trebuie să fie între 0 și 3',
          });
        }
      }
      if (data.score !== scoreScale('phq9', data.answers)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['score'],
          message: 'Scorul PHQ-9 trebuie să fie egal cu suma răspunsurilor',
        });
      }
      return;
    }

    if (data.scale === 'gad7') {
      if (data.answers.length !== 7) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['answers'],
          message: 'GAD-7 necesită exact 7 răspunsuri',
        });
        return;
      }
      for (let i = 0; i < data.answers.length; i++) {
        const value = data.answers[i] ?? -1;
        if (value < 0 || value > 3) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['answers', i],
            message: 'Fiecare răspuns GAD-7 trebuie să fie între 0 și 3',
          });
        }
      }
      const expected = scoreScale('gad7', data.answers);
      if (data.score !== expected || data.score > 21) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['score'],
          message: 'Scorul GAD-7 trebuie să fie egal cu suma răspunsurilor (0–21)',
        });
      }
      if (data.difficulty !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['difficulty'],
          message: 'GAD-7 nu include întrebarea de dificultate',
        });
      }
      return;
    }

    if (data.answers.length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['answers'],
        message: 'Stres 1–10 necesită exact 1 răspuns',
      });
      return;
    }
    const value = data.answers[0] ?? 0;
    if (value < 1 || value > 10) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['answers', 0],
        message: 'Valoarea Stres 1–10 trebuie să fie între 1 și 10',
      });
    }
    if (data.score !== value) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['score'],
        message: 'Scorul Stres 1–10 trebuie să fie egal cu răspunsul',
      });
    }
    if (data.difficulty !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['difficulty'],
        message: 'Stres 1–10 nu include întrebarea de dificultate',
      });
    }
  });
export type ScaleResultData = z.infer<typeof ScaleResultDataSchema>;

export function hasPhq9RiskSignal(data: Pick<ScaleResultData, 'scale' | 'answers'>): boolean {
  return data.scale === 'phq9' && (data.answers[8] ?? 0) > 0;
}
