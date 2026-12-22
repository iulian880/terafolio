import { z } from 'zod';
import { EnvelopeSchema, B64u32, B64uIv } from '../envelope.js';
const revision = z.number().int().positive().max(2147483647);
const limited = (max: number) =>
  EnvelopeSchema.strict().refine((e) => e.ct.length >= 22 && e.ct.length <= max);
const page = limited(65536),
  wrap = limited(2048),
  reply = limited(32768);
const locator = B64u32,
  proof = B64u32,
  recordId = z.string().uuid();
const common = {
  locator,
  revision,
  expiresAt: z.string().datetime(),
  page,
  reply: reply.nullable(),
};
export const PortalView = z.object(common).strict();
export const PortalOwnerView = z.object({ ...common, recordId, wrap }).strict();
export const PortalOwnerCommand = z.discriminatedUnion('op', [
  z.object({ op: z.literal('read'), recordId }).strict(),
  z
    .object({
      op: z.literal('create'),
      recordId,
      locator,
      proof,
      wrap,
      page,
      days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
    })
    .strict(),
  z.object({ op: z.literal('publish'), recordId, locator, revision, page }).strict(),
  z.object({ op: z.literal('revoke'), recordId, locator, revision }).strict(),
]);
export const PortalOwnerResult = z.object({ portal: PortalOwnerView.nullable() }).strict();
/** Which dossiers hold a reply. The IV names each reply, so a new one is told apart unread. */
export const MAX_PORTAL_REPLIES = 500;
export const PortalReplies = z
  .object({
    replies: z
      .array(z.object({ recordId, iv: B64uIv, expiresAt: common.expiresAt }).strict())
      .max(MAX_PORTAL_REPLIES),
  })
  .strict();
export const PortalGuestCommand = z.discriminatedUnion('op', [
  z.object({ op: z.literal('open'), locator, proof }).strict(),
  z.object({ op: z.literal('reply'), locator, proof, revision, reply }).strict(),
]);
export type PortalView = z.infer<typeof PortalView>;
export type PortalReplies = z.infer<typeof PortalReplies>;
export type PortalOwnerView = z.infer<typeof PortalOwnerView>;
export type PortalOwnerCommand = z.infer<typeof PortalOwnerCommand>;
export type PortalGuestCommand = z.infer<typeof PortalGuestCommand>;
