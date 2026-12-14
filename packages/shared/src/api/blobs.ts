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
