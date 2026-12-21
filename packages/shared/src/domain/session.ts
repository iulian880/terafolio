import { z } from 'zod';
import { IsoDateSchema } from './client.js';

export const SESSION_STATUSES = ['in_lucru', 'finalizata'] as const;
export const SessionStatusSchema = z.enum(SESSION_STATUSES);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const PAYMENT_STATUSES = ['platita', 'neplatita', 'pro_bono'] as const;
export const PaymentStatusSchema = z.enum(PAYMENT_STATUSES);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const PAYMENT_METHODS = ['cash', 'card', 'transfer'] as const;
export const PaymentMethodSchema = z.enum(PAYMENT_METHODS);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

// Labels on the paper form never change the allocated numbers or the dossier link.
const formLabels = {
  protocolLabel: z.string().max(18).optional(),
  formClientId: z.string().max(32).optional(),
  sessionLabel: z.string().max(18).optional(),
};

export const SessionRevisionSchema = z.object({
  id: z.string().uuid(),
  savedAt: z.number().int().min(0),
  deviceId: z.string().min(1).max(128),
  ...formLabels,
  date: IsoDateSchema,
  q1: z.string().max(20000),
  q2: z.string().max(20000),
  q3: z.string().max(20000),
  q4: z.string().max(20000),
  q5: z.string().max(20000),
});
export type SessionRevision = z.infer<typeof SessionRevisionSchema>;

export const SessionDataSchema = z.object({
  clientId: z.string().uuid(),
  noteDraft: z.string().max(8000).optional(),
  timer: z
    .object({
      since: z.number().int().nonnegative().nullable(),
      elapsed: z.number().int().nonnegative(),
    })
    .optional(),
  protocolNo: z.number().int().min(1),
  protocolProvisional: z.boolean(),
  allocationId: z.string().uuid().optional(),
  sessionNo: z.number().int().min(1),
  date: IsoDateSchema,
  durationMin: z.number().int().min(10).max(240),
  therapistName: z.string().max(120),
  clientLabel: z.string().max(32),
  ...formLabels,
  headerEdited: z.boolean().optional(),
  q1: z.string().max(20000),
  q2: z.string().max(20000),
  q3: z.string().max(20000),
  q4: z.string().max(20000),
  q5: z.string().max(20000),
  status: SessionStatusSchema,
  finalizedAt: z.number().int().min(0).nullable(),
  editedAfterFinalizeAt: z.number().int().min(0).nullable(),
  revisions: z.array(SessionRevisionSchema),
  supervision: z.boolean(),
  paymentStatus: PaymentStatusSchema,
  paymentMethod: PaymentMethodSchema.nullable(),
  paymentAmount: z.number().int().min(0).max(100000),
  appointmentId: z.string().uuid().nullable(),
});
export type SessionData = z.infer<typeof SessionDataSchema>;

export function formatProtocolNumber(n: number): string {
  return String(n).padStart(4, '0');
}

export function isSessionEmpty(
  s: Pick<SessionData, 'q1' | 'q2' | 'q3' | 'q4' | 'q5' | 'headerEdited' | 'noteDraft'>,
): boolean {
  return (
    !s.headerEdited &&
    !s.noteDraft?.trim() &&
    s.q1.trim() === '' &&
    s.q2.trim() === '' &&
    s.q3.trim() === '' &&
    s.q4.trim() === '' &&
    s.q5.trim() === ''
  );
}

export function sessionPreview(
  s: Pick<SessionData, 'q1' | 'q2' | 'q3' | 'q4' | 'q5'>,
  maxLen = 140,
): string {
  if (maxLen <= 0) {
    return '';
  }
  const fields = [s.q1, s.q2, s.q3, s.q4, s.q5];
  for (const raw of fields) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const collapsed = trimmed.replace(/\s+/g, ' ');
    if (collapsed.length <= maxLen) {
      return collapsed;
    }
    return `${collapsed.slice(0, maxLen - 1).trimEnd()}…`;
  }
  return '';
}

export function protocolPdfFilename(protocolNo: number, code: string, sessionNo: number): string {
  const cleaned = code
    .trim()
    .toUpperCase()
    .replace(/[^A-Za-z0-9]/g, '');
  const safeCode = cleaned.length > 0 ? cleaned : 'CLIENT';
  return `Protocol-${formatProtocolNumber(protocolNo)}-${safeCode}-sed${sessionNo}.pdf`;
}
