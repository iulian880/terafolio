import { z } from 'zod';
import { IsoDateSchema } from './client.js';

export const SCALE_KINDS = ['phq9', 'gad7', 'who5', 'core10', 'ypcore', 'stres10'] as const;
export const ScaleKindSchema = z.enum(SCALE_KINDS);
export type ScaleKind = z.infer<typeof ScaleKindSchema>;
/** Questionnaires with their own published form. Stres 1–10 is a single number. */
export const QUESTION_SCALES = ['phq9', 'gad7', 'who5', 'core10', 'ypcore'] as const;
export type QuestionScale = (typeof QUESTION_SCALES)[number];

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

export const PHQ9_TITLE = 'CHESTIONAR PRIVIND STAREA DE SĂNĂTATE A PACIENTULUI-9 (PHQ-9)' as const;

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

const CORE_OPTIONS = [
  'deloc',
  'rar',
  'câteodată',
  'des',
  'de cele mai multe ori sau tot timpul',
] as const;
const CORE_LICENSE = '© CORE System Trust: https://www.coresystemtrust.org.uk/copyright.pdf';
const CORE_LEAD = 'În ultimele 7 zile ...';
const CORE_CLOSING = 'MULȚUMESC PENTRU TIMPUL ACORDAT COMPLETĂRII ACESTUI CHESTIONAR.';

export interface ScaleOption {
  label: string;
  points: number;
}
export interface ScaleForm {
  name: string;
  title: string;
  instruction: string;
  /** Printed right above the questions. */
  lead?: string;
  items: readonly string[];
  /** In the order they are printed, with the points of an item that is not reversed. */
  options: readonly ScaleOption[];
  /** Items about something good, where the points go the other way round. */
  reversed?: readonly number[];
  /** What the sum is multiplied by. */
  factor?: number;
  /** The question about suicide or self-harm: any answer above zero is a signal. */
  risk?: { item: number; about: string };
  /** The form shows the points next to each answer. */
  printsPoints?: boolean;
  closing?: string;
  license: string;
}

const inOrder = (labels: readonly string[]): ScaleOption[] =>
  labels.map((label, points) => ({ label, points }));

/** Sources, licences and what was changed: docs/reference/scale-*.md. */
export const SCALE_FORMS: Record<QuestionScale, ScaleForm> = {
  phq9: {
    name: 'PHQ-9',
    title: PHQ9_TITLE,
    instruction: PHQ9_INSTRUCTION,
    items: PHQ9_ITEMS,
    options: inOrder(PHQ_GAD_ANSWER_OPTIONS),
    risk: { item: 8, about: 'Gânduri de moarte sau de auto-vătămare' },
    license: PFIZER_SCALE_LICENSE,
  },
  gad7: {
    name: 'GAD-7',
    title: GAD7_TITLE,
    instruction: GAD7_INSTRUCTION,
    items: GAD7_ITEMS,
    options: inOrder(PHQ_GAD_ANSWER_OPTIONS),
    license: PFIZER_SCALE_LICENSE,
  },
  who5: {
    name: 'WHO-5',
    title: 'Chestionarul OMS al celor 5 criterii de apreciere a stării de bine (versiunea 1998)',
    instruction:
      'Vă rugăm să indicați pentru fiecare din următoarele afirmații care este cea mai apropiată de cum v-ați simțit în ultimele două săptămâni. De notat că valorile mai mari arată o mai bună stare.',
    lead: 'Ultimele două săptămâni',
    items: [
      'M-am simțit vesel(ă) și bine dispus(ă)',
      'M-am simțit calm(ă) și relaxat(ă)',
      'M-am simțit activ(ă) și în putere',
      'M-am simțit proaspăt(ă) și odihnit(ă) la trezire',
      'Viața mea de zi de zi a fost plină de lucruri care m-au interesat',
    ],
    options: [
      { label: 'Tot timpul', points: 5 },
      { label: 'Majoritatea timpului', points: 4 },
      { label: 'Mai mult de jumătate din timp', points: 3 },
      { label: 'Mai puțin de jumătate din timp', points: 2 },
      { label: 'Câteodată', points: 1 },
      { label: 'Niciodată', points: 0 },
    ],
    factor: 4,
    printsPoints: true,
    license:
      'World Health Organization. The World Health Organization-Five Well-Being Index (WHO-5). Geneva: World Health Organization; 2024. Licență: CC BY-NC-SA 3.0 IGO. Traducerea în română din 1998, publicată de OMS, a fost adaptată de Terafolio (diacritice, forme de gen, instrucțiune scurtată) și rămâne sub aceeași licență. OMS nu răspunde pentru conținutul sau exactitatea adaptării. Ediția originală în engleză este cea autentică.',
  },
  core10: {
    name: 'CORE-10',
    title: 'CORE-10',
    instruction:
      'Vă rog citiți instrucțiunile întâi. Acest chestionar conține 10 de enunțuri despre felul în care v-ați simțit în ultimele 7 zile. Vă rugăm citiți fiecare enunț și gândiți-vă cât de des v-ați simțit astfel în ultimele 7 zile. Apoi marcați căsuța cu răspunsul care vi se potrivește.',
    lead: CORE_LEAD,
    items: [
      'M-am simțit încordat/ă, neliniștit/ă sau nervos/nervoasă',
      'Am simțit că am cui să cer sprijin la nevoie',
      'M-am simțit în stare să fac față când lucrurile mergeau prost',
      'Am simțit că e prea mult pentru mine să vorbesc cu oamenii',
      'Am simțit frică extremă sau panică',
      'Mi-am făcut planuri să-mi pun capăt zilelor',
      'Am avut dificultăți să adorm sau să dorm',
      'M-am simțit disperat/ă sau fără speranță',
      'M-am simțit nefericit/ă',
      'Imagini sau amintiri nedorite m-au făcut să sufăr',
    ],
    options: inOrder(CORE_OPTIONS),
    reversed: [1, 2],
    risk: { item: 5, about: 'Planuri de a-și pune capăt zilelor' },
    printsPoints: true,
    closing: CORE_CLOSING,
    license: CORE_LICENSE,
  },
  ypcore: {
    name: 'YP-CORE',
    title: 'YP-CORE',
    instruction:
      'Aceste enunțuri se referă la felul în care te-ai simțit în ultimele 7 zile. Citește cu atenție fiecare enunț. Gândește-te cât de des te-ai simțit astfel în ultimele 7 zile și marchează cu un X căsuța care ți se potrivește.',
    lead: CORE_LEAD,
    items: [
      'M-am simțit iritat/ă și enervat/ă',
      'N-am avut chef să vorbesc cu nimeni',
      'M-am simțit în stare să fac față când lucrurile mergeau prost',
      'M-am gândit să mă rănesc',
      'A fost cineva căruia m-am simțit în stare să-i cer ajutorul',
      'Gândurile și sentimentele mele m-au făcut să sufăr',
      'Problemele mele păreau prea mari pentru mine',
      'Mi-a fost greu să adorm sau să dorm',
      'M-am simțit nefericit/ă',
      'Am făcut toate lucrurile pe care mi le-am propus',
    ],
    options: inOrder(CORE_OPTIONS),
    reversed: [2, 4, 9],
    risk: { item: 3, about: 'Gânduri de a se răni' },
    printsPoints: true,
    closing: CORE_CLOSING,
    license: CORE_LICENSE,
  },
};

const topPoints = ({ options }: ScaleForm) => Math.max(...options.map(({ points }) => points));

/** The answers of one question, each with the points it is kept as. */
export function scaleOptions(scale: QuestionScale, item: number): readonly ScaleOption[] {
  const form = SCALE_FORMS[scale];
  if (!form.reversed?.includes(item)) return form.options;
  const top = topPoints(form);
  return form.options.map(({ label, points }) => ({ label, points: top - points }));
}

export function scaleMax(scale: ScaleKind): number {
  if (scale === 'stres10') return 10;
  const form = SCALE_FORMS[scale];
  return form.items.length * topPoints(form) * (form.factor ?? 1);
}

/** Answers are kept as points, so a reversed item is already counted the right way. */
export function scoreScale(scale: ScaleKind, answers: readonly number[]): number {
  if (scale === 'stres10') return answers[0] ?? 0;
  return answers.reduce((sum, points) => sum + points, 0) * (SCALE_FORMS[scale].factor ?? 1);
}

/** Every question answered, with something that can be chosen for it. */
export function hasValidAnswers(scale: ScaleKind, answers: readonly number[]): boolean {
  if (scale === 'stres10') {
    const [value = 0] = answers;
    return answers.length === 1 && Number.isInteger(value) && value >= 1 && value <= 10;
  }
  return (
    answers.length === SCALE_FORMS[scale].items.length &&
    answers.every((points, item) =>
      scaleOptions(scale, item).some((option) => option.points === points),
    )
  );
}

/** Only for the scales whose published bands apply as they are. */
export function scaleSeverity(scale: ScaleKind, score: number): ScaleSeverity | null {
  if (scale !== 'phq9' && scale !== 'gad7') return null;
  if (score <= 4) return 'minima';
  if (score <= 9) return 'usoara';
  if (score <= 14) return 'moderata';
  if (scale === 'phq9' && score <= 19) return 'moderat_severa';
  return 'severa';
}

export const ScaleResultDataSchema = z
  .object({
    clientId: z.string().uuid(),
    sessionId: z.string().uuid().nullable(),
    scale: ScaleKindSchema,
    /** The points of each question. */
    answers: z.array(z.number().int()),
    score: z.number().int().min(0).max(100),
    difficulty: z.number().int().min(0).max(3).nullable(),
    date: IsoDateSchema,
    /** Filled in by the patient alone, in the portal. */
    source: z.literal('portal').optional(),
  })
  .superRefine(({ scale, answers, score, difficulty }, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (!hasValidAnswers(scale, answers))
      issue('answers', 'Răspunsurile nu se potrivesc cu întrebările scalei');
    else if (score !== scoreScale(scale, answers))
      issue('score', 'Scorul nu corespunde răspunsurilor');
    if (difficulty !== null && scale !== 'phq9')
      issue('difficulty', 'Întrebarea de dificultate există doar în PHQ-9');
  });
export type ScaleResultData = z.infer<typeof ScaleResultDataSchema>;

/** An answer about suicide or self-harm, on any scale that asks. */
export function hasRiskSignal({
  scale,
  answers,
}: Pick<ScaleResultData, 'scale' | 'answers'>): boolean {
  const risk = scale === 'stres10' ? undefined : SCALE_FORMS[scale].risk;
  return !!risk && (answers[risk.item] ?? 0) > 0;
}
