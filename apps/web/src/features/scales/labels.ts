import {
  QUESTION_SCALES,
  SCALE_FORMS,
  SCALE_KINDS,
  scaleMax,
  scaleOptions,
  type QuestionScale,
  type ScaleKind,
  type ScaleResultData,
  type ScaleSeverity,
} from '@terafolio/shared';
import { t } from '../../text/ro';

export const SCALE_SHORT_LABELS = Object.fromEntries(
  SCALE_KINDS.map((kind) => [kind, kind === 'stres10' ? 'Stres 1–10' : SCALE_FORMS[kind].name]),
) as Record<ScaleKind, string>;

export const SCALE_MAX_SCORE = Object.fromEntries(
  SCALE_KINDS.map((kind) => [kind, scaleMax(kind)]),
) as Record<ScaleKind, number>;

export const isQuestionScale = (scale: ScaleKind): scale is QuestionScale =>
  (QUESTION_SCALES as readonly ScaleKind[]).includes(scale);

/** What was answered, in the words of the form. */
export const answerLabel = (scale: QuestionScale, item: number, points: number | undefined) =>
  scaleOptions(scale, item).find((option) => option.points === points)?.label ?? '';

/** The question about suicide or self-harm: its number, its topic and the answer given to it. */
export function riskOf(scale: ScaleKind, answers: ScaleResultData['answers'] = []) {
  const risk = isQuestionScale(scale) ? SCALE_FORMS[scale].risk : undefined;
  if (!risk || !isQuestionScale(scale)) return null;
  const points = answers[risk.item] ?? 0;
  return {
    no: risk.item + 1,
    about: risk.about,
    points,
    max: Math.max(...scaleOptions(scale, risk.item).map((option) => option.points)),
    said: answerLabel(scale, risk.item, points),
  };
}

const SEVERITY_LABELS: Record<ScaleSeverity, string> = {
  minima: t.scales.severity.minimal,
  usoara: t.scales.severity.mild,
  moderata: t.scales.severity.moderate,
  moderat_severa: t.scales.severity.moderately_severe,
  severa: t.scales.severity.severe,
};

export function formatSeverityLabel(severity: ScaleSeverity): string {
  return SEVERITY_LABELS[severity];
}

export function displayIsoDate(iso: string): string {
  return iso.split('-').reverse().join('.');
}
