import { z } from 'zod';

export const ALLOWED_DOCUMENT_MIMES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
] as const;
export const DocumentMimeSchema = z.enum(ALLOWED_DOCUMENT_MIMES);
export type DocumentMime = z.infer<typeof DocumentMimeSchema>;

export const ALLOWED_LOGO_MIMES = ['image/png', 'image/jpeg'] as const;
export const LogoMimeSchema = z.enum(ALLOWED_LOGO_MIMES);
export type LogoMime = z.infer<typeof LogoMimeSchema>;

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_LOGO_BYTES = 1 * 1024 * 1024;
export const ACCOUNT_BLOB_QUOTA_BYTES = 250 * 1024 * 1024;
export const LOCAL_BLOB_CACHE_MAX_BYTES = 50 * 1024 * 1024;

export const DocumentDataSchema = z.object({
  clientId: z.string().uuid(),
  name: z.string().trim().min(1).max(180),
  mime: DocumentMimeSchema,
  size: z.number().int().min(1).max(MAX_DOCUMENT_BYTES),
  blobId: z.string().uuid(),
});
export type DocumentData = z.infer<typeof DocumentDataSchema>;

const textDecoder = new TextDecoder('utf-8', { fatal: false });

export function detectSafeFileMime(bytes: Uint8Array, declaredMime: string): DocumentMime | null {
  if (bytes.length === 0) {
    return null;
  }

  // PDF: %PDF-
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  // PNG: \x89PNG\r\n\x1a\n
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: \xFF\xD8\xFF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // text/plain: only when explicitly declared, no null bytes, no HTML/SVG polyglot header
  if (declaredMime.trim().toLowerCase() === 'text/plain') {
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0x00) {
        return null;
      }
    }
    const sample = textDecoder
      .decode(bytes.subarray(0, 512))
      .replace(/^\uFEFF/, '')
      .trimStart()
      .toLowerCase();
    if (
      sample.startsWith('<svg') ||
      sample.startsWith('<!doctype html') ||
      sample.startsWith('<html') ||
      (sample.startsWith('<?xml') && sample.includes('<svg'))
    ) {
      return null;
    }
    return 'text/plain';
  }

  return null;
}
