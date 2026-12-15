import { z } from 'zod';

export const ERROR_CODES = [
  'invalid_input',
  'unauthorized',
  'forbidden',
  'totp_required',
  'invalid_credentials',
  'invalid_code',
  'code_expired',
  'too_many_attempts',
  'rate_limited',
  'email_taken',
  'onboarding_required',
  'dek_proof_invalid',
  'conflict',
  'payload_too_large',
  'quota_exceeded',
  'email_unverified',
  'invalid_iv',
  'not_found',
  'cannot_revoke_current',
  'invalid_confirmation',
  'account_deleted',
  'terms_outdated',
  'internal',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: ErrorCodeSchema,
  retryAfterSec: z.number().min(0).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
