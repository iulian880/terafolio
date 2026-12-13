import { z } from 'zod';
import { b64u } from './bytes.js';

const B64U_RE = /^[A-Za-z0-9_-]+$/;

export function isValidB64u(value: string, expectedBytes?: number): boolean {
  if (!B64U_RE.test(value)) {
    return false;
  }
  try {
    const decoded = b64u.decode(value);
    if (expectedBytes !== undefined) {
      return decoded.length === expectedBytes;
    }
    return decoded.length > 0;
  } catch {
    return false;
  }
}

export const B64u16 = z.string().refine((value) => isValidB64u(value, 16), {
  message: 'Valoare base64url invalidă (exact 16 octeți necesari)',
});
export type B64u16 = z.infer<typeof B64u16>;

export const B64u32 = z.string().refine((value) => isValidB64u(value, 32), {
  message: 'Valoare base64url invalidă (exact 32 de octeți necesari)',
});
export type B64u32 = z.infer<typeof B64u32>;

export const B64uIv = z
  .string()
  .length(16)
  .refine((value) => isValidB64u(value, 12), {
    message: 'IV base64url invalid (exact 12 octeți / 16 caractere)',
  });

export const B64uNonEmpty = z
  .string()
  .min(1)
  .refine((value) => isValidB64u(value), {
    message: 'Valoare base64url invalidă',
  });

export const EnvelopeSchema = z.object({
  v: z.literal(1),
  iv: B64uIv,
  ct: B64uNonEmpty,
});

export type Envelope = z.infer<typeof EnvelopeSchema>;

export const MAX_WRAPPED_DEK_CT_LEN = 256;

export const WrappedDekEnvelopeSchema = z.object({
  v: z.literal(1),
  iv: B64uIv,
  ct: z
    .string()
    .min(1)
    .max(MAX_WRAPPED_DEK_CT_LEN)
    .refine((value) => isValidB64u(value), {
      message: 'Valoare base64url invalidă',
    }),
});

export type WrappedDekEnvelope = z.infer<typeof WrappedDekEnvelopeSchema>;
