import { z } from 'zod';
import { KdfParamsSchema } from '../crypto-constants.js';
import { B64u16, B64u32, WrappedDekEnvelopeSchema } from '../envelope.js';
import { LegalVersionSchema } from '../legal.js';

export const EmailSchema = z.string().trim().toLowerCase().email().max(254);

export const EmailCodeSchema = z.string().regex(/^\d{8}$/);
export const TotpCodeSchema = z.string().regex(/^\d{6}$/);
export const BackupCodeSchema = z.string().min(1).max(64);
export const RecoveryCodeSchema = z
  .string()
  .regex(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){7}$/);

export const AuthStageSchema = z.enum(['onboarding', 'full']);
export type AuthStage = z.infer<typeof AuthStageSchema>;
export const RememberDeviceSchema = z.enum(['30', '90', 'always']);
export type RememberDevice = z.infer<typeof RememberDeviceSchema>;

export const PreloginBody = z.object({
  email: EmailSchema,
});
export type PreloginBody = z.infer<typeof PreloginBody>;

export const PreloginResponse = z.object({
  kdfSalt: B64u16,
  kdfParams: KdfParamsSchema,
});
export type PreloginResponse = z.infer<typeof PreloginResponse>;

export const RegisterBody = z.object({
  rememberDevice: RememberDeviceSchema.optional(),
  userId: z.string().uuid(),
  email: EmailSchema,
  authKey: B64u32,
  kdfSalt: B64u16,
  kdfParams: KdfParamsSchema,
  wrappedDekPassword: WrappedDekEnvelopeSchema,
  dekProof: B64u32,
  /** Versiunea documentelor legale acceptate în mod expres la crearea contului. */
  termsVersion: LegalVersionSchema,
});
export type RegisterBody = z.infer<typeof RegisterBody>;

export const VerifyEmailBody = z.object({
  code: EmailCodeSchema,
  skipTotp: z.boolean().optional(),
});
export type VerifyEmailBody = z.infer<typeof VerifyEmailBody>;

export const TotpSetupBody = z.object({
  authKey: B64u32.optional(),
  totp: TotpCodeSchema.optional(),
  backupCode: BackupCodeSchema.optional(),
});
export type TotpSetupBody = z.infer<typeof TotpSetupBody>;

export const TotpSetupResponse = z.object({
  secret: z.string().min(1),
  otpauthUri: z.string().min(1),
});
export type TotpSetupResponse = z.infer<typeof TotpSetupResponse>;

export const TotpConfirmBody = z.object({
  totp: TotpCodeSchema,
});
export type TotpConfirmBody = z.infer<typeof TotpConfirmBody>;

export const TotpConfirmResponse = z.object({
  backupCodes: z.array(BackupCodeSchema).length(10),
});
export type TotpConfirmResponse = z.infer<typeof TotpConfirmResponse>;

export const LoginBody = z.object({
  rememberDevice: RememberDeviceSchema.optional(),
  email: EmailSchema,
  authKey: B64u32,
  totp: TotpCodeSchema.optional(),
  backupCode: BackupCodeSchema.optional(),
});
export type LoginBody = z.infer<typeof LoginBody>;

export const LoginResponse = z.object({
  userId: z.string().uuid(),
  stage: AuthStageSchema,
  wrappedDekPassword: WrappedDekEnvelopeSchema.optional(),
});
export type LoginResponse = z.infer<typeof LoginResponse>;

export const UnlockBody = z.object({
  authKey: B64u32,
});
export type UnlockBody = z.infer<typeof UnlockBody>;

export const UnlockResponse = z.object({
  userId: z.string().uuid(),
  wrappedDekPassword: WrappedDekEnvelopeSchema,
});
export type UnlockResponse = z.infer<typeof UnlockResponse>;
export const DeviceUnlockResponse = z.object({ userId: z.string().uuid(), salt: B64u32 });

export const PendingTotpResetSchema = z.object({
  effectiveAt: z.string(),
});
export type PendingTotpReset = z.infer<typeof PendingTotpResetSchema>;

export const MeResponse = z.object({
  rememberDevice: RememberDeviceSchema.optional(),
  canViewAnalytics: z.literal(true).optional(),
  analyticsStepUp: z.literal(true).optional(),
  userId: z.string().uuid(),
  email: EmailSchema,
  stage: AuthStageSchema,
  emailVerified: z.boolean(),
  totpEnabled: z.boolean(),
  recoverySet: z.boolean(),
  kdfSalt: B64u16,
  kdfParams: KdfParamsSchema,
  pendingTotpReset: PendingTotpResetSchema.nullable(),
  /** Versiunea documentelor legale acceptată de cont; null dacă nu a acceptat niciuna. */
  termsVersion: z.string().nullable(),
});
export type MeResponse = z.infer<typeof MeResponse>;

export const AdminFactor = z.union([
  z.object({ totp: TotpCodeSchema }).strict(),
  z.object({ backupCode: BackupCodeSchema }).strict(),
]);
export const AdminAccess = z.discriminatedUnion('status', [
  z.object({ status: z.literal('enroll') }),
  z.object({ status: z.literal('verify') }),
  z.object({ status: z.literal('granted'), validForMs: z.number().int().positive() }),
]);
export type AdminAccess = z.infer<typeof AdminAccess>;

export const RecoveryRotateBody = z.object({
  dekProof: B64u32,
  recoverySalt: B64u16,
  wrappedDekRecovery: WrappedDekEnvelopeSchema,
  /** Present only when the user asked for the code by email; otherwise it stays on the device. */
  recoveryCode: RecoveryCodeSchema.optional(),
});
export type RecoveryRotateBody = z.infer<typeof RecoveryRotateBody>;

export const PasswordChangeBody = z.object({
  currentAuthKey: B64u32,
  newAuthKey: B64u32,
  newKdfSalt: B64u16,
  newKdfParams: KdfParamsSchema,
  newWrappedDekPassword: WrappedDekEnvelopeSchema,
  dekProof: B64u32,
});
export type PasswordChangeBody = z.infer<typeof PasswordChangeBody>;

export const RecoveryRequestBody = z.object({
  email: EmailSchema,
});
export type RecoveryRequestBody = z.infer<typeof RecoveryRequestBody>;

export const RecoveryStartBody = z.object({
  email: EmailSchema,
  code: EmailCodeSchema,
  totp: TotpCodeSchema.optional(),
  backupCode: BackupCodeSchema.optional(),
});
export type RecoveryStartBody = z.infer<typeof RecoveryStartBody>;

export const RecoveryStartResponse = z.object({
  userId: z.string().uuid(),
  recoverySalt: B64u16,
  wrappedDekRecovery: WrappedDekEnvelopeSchema,
});
export type RecoveryStartResponse = z.infer<typeof RecoveryStartResponse>;

export const RecoveryCompleteBody = z.object({
  email: EmailSchema,
  code: EmailCodeSchema,
  requestId: z.string().uuid(),
  dekProof: B64u32,
  newAuthKey: B64u32,
  newKdfSalt: B64u16,
  newKdfParams: KdfParamsSchema,
  newWrappedDekPassword: WrappedDekEnvelopeSchema,
  newRecoverySalt: B64u16,
  newWrappedDekRecovery: WrappedDekEnvelopeSchema,
  /** Present only when the user asked for the code by email; otherwise it stays on the device. */
  newRecoveryCode: RecoveryCodeSchema.optional(),
});
export type RecoveryCompleteBody = z.infer<typeof RecoveryCompleteBody>;

export const DeviceResetCompleteBody = z.object({
  code: EmailCodeSchema,
  dekProof: B64u32,
  newAuthKey: B64u32,
  newKdfSalt: B64u16,
  newKdfParams: KdfParamsSchema,
  newWrappedDekPassword: WrappedDekEnvelopeSchema,
});
export type DeviceResetCompleteBody = z.infer<typeof DeviceResetCompleteBody>;

export const TotpLostRequestBody = z.object({
  email: EmailSchema,
});
export type TotpLostRequestBody = z.infer<typeof TotpLostRequestBody>;

export const TotpLostConfirmBody = z.object({
  email: EmailSchema,
  code: EmailCodeSchema,
});
export type TotpLostConfirmBody = z.infer<typeof TotpLostConfirmBody>;

export const TotpLostConfirmResponse = z.object({
  effectiveAt: z.string(),
});
export type TotpLostConfirmResponse = z.infer<typeof TotpLostConfirmResponse>;
