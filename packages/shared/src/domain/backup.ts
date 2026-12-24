import { z } from 'zod';
import { KdfParamsSchema } from '../crypto-constants.js';
import { B64u16, B64uIv, B64uNonEmpty } from '../envelope.js';
import { DocumentMimeSchema } from './document.js';
import { createRecordPayloadSchema } from './record.js';

export const BACKUP_FORMAT = 'terafolio-backup';
/** Files saved before 2026-12-24. People keep backups for years, so these stay readable forever. */
export const LEGACY_BACKUP_FORMAT = 'dosare-clienti-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_STALE_DAYS = 30;

/** The file on disk: only KDF parameters, salt, IV and ciphertext — never plaintext. */
export const BackupFileSchema = z.object({
  format: z.enum([BACKUP_FORMAT, LEGACY_BACKUP_FORMAT]),
  v: z.literal(BACKUP_VERSION),
  kdf: KdfParamsSchema,
  salt: B64u16,
  iv: B64uIv,
  ct: B64uNonEmpty,
});
export type BackupFile = z.infer<typeof BackupFileSchema>;

/** Additional authenticated data: binds the ciphertext to the format and version in its header. */
export function backupAad({ format, v }: Pick<BackupFile, 'format' | 'v'>): string {
  return `${format}/v${v}`;
}

export const BackupBlobSchema = z.object({
  id: z.string().uuid(),
  mime: DocumentMimeSchema,
  data: B64uNonEmpty,
});
export type BackupBlob = z.infer<typeof BackupBlobSchema>;

/** The decrypted content of a backup file. */
export const BackupPayloadSchema = z.object({
  exportedAt: z.string().datetime(),
  // Ids become IndexedDB keys and sync paths: a hand-made file must not smuggle in anything else.
  records: z.array(createRecordPayloadSchema(z.unknown()).extend({ id: z.string().uuid() })),
  blobs: z.array(BackupBlobSchema),
});
export type BackupPayload = z.infer<typeof BackupPayloadSchema>;

const SEDILLA_AND_COMMA_S = /[\u0219\u015F\u0218\u015E]/g;

/** True for „ȘTERG”, also typed without diacritics and in any letter case. */
export function isDeleteConfirmation(input: string): boolean {
  const folded = input
    .trim()
    .normalize('NFC')
    .replace(SEDILLA_AND_COMMA_S, (ch) => (ch === '\u0219' || ch === '\u015F' ? 's' : 'S'));
  return folded.toUpperCase() === 'STERG';
}
