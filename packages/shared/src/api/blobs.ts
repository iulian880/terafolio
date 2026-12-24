import { z } from 'zod';

export const BlobQuotaResponse = z.object({
  usedBytes: z.number().int().min(0),
  quotaBytes: z.number().int().min(1),
});
export type BlobQuotaResponse = z.infer<typeof BlobQuotaResponse>;

export const BlobPutResponse = z.object({
  id: z.string().uuid(),
  size: z.number().int().min(1),
  usedBytes: z.number().int().min(0),
  quotaBytes: z.number().int().min(1),
});
export type BlobPutResponse = z.infer<typeof BlobPutResponse>;

/** Values of the `X-Terafolio-Blob-Kind` upload header; `logo` gets the smaller size cap. */
export const BLOB_KIND_HEADER = 'X-Terafolio-Blob-Kind';
export const BlobKindSchema = z.enum(['logo', 'document']);
export type BlobKind = z.infer<typeof BlobKindSchema>;

export const BlobListEntrySchema = z.object({
  id: z.string().uuid(),
  size: z.number().int().min(1),
  createdAt: z.string().datetime(),
});
export type BlobListEntry = z.infer<typeof BlobListEntrySchema>;

/** `GET /api/blobs`: ids and sizes only, for client-side orphan reconciliation. */
export const BlobListResponse = z.object({ blobs: z.array(BlobListEntrySchema) });
export type BlobListResponse = z.infer<typeof BlobListResponse>;
