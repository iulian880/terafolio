import { formatProtocolNumber, type SessionData } from '@terafolio/shared';
import { t } from '../../text/ro';

// One 16 pt row on the supplied A4 page corresponds to one writing line in the editor.
export const accpiAnswers = [
  { field: 'q1', name: 'starea_clientului', top: 260, rows: 3 },
  { field: 'q2', name: 'diagnostic_sedinta', top: 357, rows: 2 },
  { field: 'q3', name: 'lucru_astazi', top: 438, rows: 4 },
  { field: 'q4', name: 'interventii_terapeut', top: 551, rows: 4 },
  { field: 'q5', name: 'concluzii_mai_departe', top: 664, rows: 3 },
] as const;

export function formLabels(data: SessionData) {
  return {
    protocolLabel:
      data.protocolLabel?.trim() ||
      (data.protocolProvisional ? t.library.provisional : formatProtocolNumber(data.protocolNo)),
    formClientId: data.formClientId?.trim() || data.clientLabel,
    sessionLabel: data.sessionLabel?.trim() || String(data.sessionNo),
  };
}
