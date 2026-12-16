import { z } from 'zod';
import { LogoMimeSchema } from './document.js';

export const AUTO_LOCK_MINUTES = [1, 2, 5, 10] as const;
export const AutoLockMinSchema = z.union([z.literal(1), z.literal(2), z.literal(5), z.literal(10)]);
export type AutoLockMin = z.infer<typeof AutoLockMinSchema>;

export const THEME_MODES = ['system', 'light', 'dark'] as const;
export const ThemeSchema = z.enum(THEME_MODES);
export const ShelfSortSchema = z.enum([
  'standard',
  'manual',
  'name',
  'code',
  'newest',
  'session',
  'next',
  'count',
]);
export type ShelfSort = z.infer<typeof ShelfSortSchema>;
export type Theme = z.infer<typeof ThemeSchema>;

export const ProfileDataSchema = z.object({
  therapistName: z.string().max(120),
  practiceName: z.string().max(120),
  autoLockMin: AutoLockMinSchema,
  theme: ThemeSchema,
  shelfOrder: z.array(z.string().uuid()).optional(),
  shelfSort: ShelfSortSchema.optional(),
  defaultDurationMin: z.number().int().min(10).max(240),
  defaultFee: z.number().int().min(0).max(100000),
  logoBlobId: z.string().uuid().nullable().optional(),
  logoMime: LogoMimeSchema.nullable().optional(),
  /** When the last backup file was saved, on any device (synced like every profile field). */
  lastBackupAt: z.string().datetime().nullable().optional(),
});
export type ProfileData = z.infer<typeof ProfileDataSchema>;

export const PROFILE_DEFAULTS: ProfileData = {
  therapistName: '',
  practiceName: '',
  autoLockMin: 2,
  theme: 'system',
  defaultDurationMin: 50,
  defaultFee: 0,
};

export const PROFILE_ID = '00000000-0000-7000-8000-000000000001' as const;
