import type { ScaleKind, ScaleSeverity } from '@dc/shared';
import { t } from '../../text/ro';

export const SCALE_SHORT_LABELS: Record<ScaleKind, string> = {
  phq9: 'PHQ-9',
  gad7: 'GAD-7',
  stres10: 'Stres 1–10',
};

export const SCALE_MAX_SCORE: Record<ScaleKind, number> = {
  phq9: 27,
  gad7: 21,
  stres10: 10,
};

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
