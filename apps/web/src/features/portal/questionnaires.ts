import {
  GAD7_INSTRUCTION,
  GAD7_ITEMS,
  GAD7_TITLE,
  PHQ9_INSTRUCTION,
  PHQ9_ITEMS,
  PHQ9_TITLE,
} from '@dc/shared';
import type { PortalScale } from './model';

/** The official wording, unchanged for the patient and for the therapist. */
export const questionnaires: Record<
  PortalScale,
  { name: string; title: string; instruction: string; items: readonly string[] }
> = {
  phq9: { name: 'PHQ-9', title: PHQ9_TITLE, instruction: PHQ9_INSTRUCTION, items: PHQ9_ITEMS },
  gad7: { name: 'GAD-7', title: GAD7_TITLE, instruction: GAD7_INSTRUCTION, items: GAD7_ITEMS },
};

/**
 * Where a patient can ask for help at once. Numbers and hours were checked on
 * 22 December 2026 on antisuicid.ro and deprehub.ro. Check them again on the
 * same pages before changing anything here.
 */
export const helpLines = [
  { number: '112', name: 'Urgențe', when: 'pericol imediat, la orice oră' },
  { number: '0374 456 420', name: 'depreHUB', when: 'sprijin psihologic, zi și noapte' },
  {
    number: '0800 801 200',
    name: 'TelVerde Antisuicid',
    when: 'gratuit, vineri, sâmbătă și duminică, 19:00–07:00',
  },
] as const;
