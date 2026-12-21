import { z } from 'zod';
import { B64u32 } from '../envelope.js';
import { isDeleteConfirmation } from '../domain/backup.js';
import { EmailSchema, RememberDeviceSchema } from './auth.js';

export const OnlineAccounts = z
  .object({
    accounts: z.array(
      z.object({ email: EmailSchema, sessions: z.number().int().positive() }).strict(),
    ),
  })
  .strict();
export type OnlineAccounts = z.infer<typeof OnlineAccounts>;

export const REGISTERED_PAGE_SIZE = 10;
export const RegisteredQuery = z
  .object({
    page: z.number().int().min(1).max(100_000_000),
    query: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .refine((value) => !value.includes('\0')),
    sort: z.enum(['created', 'active', 'email', 'logins', 'duration']),
  })
  .strict();
export type RegisteredQuery = z.infer<typeof RegisteredQuery>;

export const RegisteredAccounts = z
  .object({
    page: z.number().int().positive(),
    total: z.number().int().nonnegative(),
    timingSince: z.string().date().nullable(),
    accounts: z
      .array(
        z
          .object({
            email: EmailSchema,
            createdAt: z.string().datetime(),
            lastSeenAt: z.string().datetime().nullable(),
            emailVerified: z.boolean(),
            loginCount: z.number().int().nonnegative(),
            visibleSeconds: z.number().int().nonnegative(),
          })
          .strict(),
      )
      .max(REGISTERED_PAGE_SIZE),
  })
  .strict();
export type RegisteredAccounts = z.infer<typeof RegisteredAccounts>;

/** Single source of truth for audit event types (server writes them, client labels them). */
export const AUDIT_EVENT_TYPES = [
  'login',
  'login_esuat',
  'parola_schimbata',
  'recuperare',
  '2fa_configurat',
  'coduri_rezerva_regenerate',
  '2fa_pierdut_cerere',
  '2fa_pierdut_anulat',
  '2fa_resetat',
  'cod_recuperare_regenerat',
  'resetare_dispozitiv',
  'sesiune_revocata',
  'sesiuni_revocate_toate',
  '2fa_verificare_esuata',
  'deblocare_esuata',
] as const;
export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

export const AUDIT_LIST_LIMIT = 50;

export const SessionInfoSchema = z.object({
  /** base64url of the stored token hash: identifies a session, cannot authenticate. */
  id: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  createdAt: z.string().datetime(),
  lastSeenAt: z.string().datetime(),
  ipTrunc: z.string().max(64),
  userAgent: z.string().max(256),
  current: z.boolean(),
  rememberDevice: RememberDeviceSchema.optional(),
});
export type SessionInfo = z.infer<typeof SessionInfoSchema>;

export const SessionsListResponseSchema = z.object({ sessions: z.array(SessionInfoSchema) });
export type SessionsListResponse = z.infer<typeof SessionsListResponseSchema>;

export const RevokeOthersResponseSchema = z.object({ revoked: z.number().int().min(0) });
export type RevokeOthersResponse = z.infer<typeof RevokeOthersResponseSchema>;

export const AuditEventSchema = z.object({
  type: z.enum(AUDIT_EVENT_TYPES),
  createdAt: z.string().datetime(),
  ipTrunc: z.string().max(64),
  userAgent: z.string().max(256),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const AuditListResponseSchema = z.object({
  events: z.array(AuditEventSchema).max(AUDIT_LIST_LIMIT),
});
export type AuditListResponse = z.infer<typeof AuditListResponseSchema>;

export const DeleteAccountRequestSchema = z.object({
  authKey: B64u32,
  confirmation: z.string().max(32).refine(isDeleteConfirmation),
});
export type DeleteAccountRequest = z.infer<typeof DeleteAccountRequestSchema>;
