import { z } from 'zod';

/**
 * Versiunea în vigoare a celor două documente acceptate: termenii și condițiile
 * și acordul de prelucrare a datelor. Se schimbă la fiecare modificare a lor; conturile care au
 * acceptat o versiune mai veche sunt rugate să o accepte pe cea nouă înainte să continue.
 */
export const LEGAL_VERSION = '2026-12-23';
/** The privacy notice is informational and dated separately from the agreements. */
export const PRIVACY_NOTICE_VERSION = '2026-12-23';

export const LegalVersionSchema = z.string().min(1).max(32);

export const AcceptTermsBody = z.object({
  version: LegalVersionSchema,
});
export type AcceptTermsBody = z.infer<typeof AcceptTermsBody>;
