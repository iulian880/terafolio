import { z } from 'zod';
import { LogoMimeSchema } from './document.js';
import { LocalTimeSchema } from './appointment.js';

export const AUTO_LOCK_MINUTES = [1, 2, 5, 10] as const;
export const AutoLockMinSchema = z.union([z.literal(1), z.literal(2), z.literal(5), z.literal(10)]);
export type AutoLockMin = z.infer<typeof AutoLockMinSchema>;

export const THEME_MODES = ['system', 'light', 'dark'] as const;
export const ThemeSchema = z.enum(THEME_MODES);
export const PALETTES = [
  'forest',
  'rose',
  'lavender',
  'peach',
  'sage',
  'ocean',
  'plum',
  'graphite',
  'aurora',
  'sunset',
  'midnight',
  'amber',
] as const;
export const DESIGNS = ['atelier', 'petals', 'studio'] as const;
export type Palette = (typeof PALETTES)[number];
export type Design = (typeof DESIGNS)[number];
export const DEFAULT_PALETTE = 'forest' satisfies Palette;
export const DEFAULT_DESIGN = 'atelier' satisfies Design;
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
export const DOSSIER_SECTIONS = [
  'general',
  'sessions',
  'plan',
  'appointments',
  'scales',
  'documents',
] as const;
export type DossierSection = (typeof DOSSIER_SECTIONS)[number];

// Monday first. Stored only inside the encrypted profile.
export const CalendarPreferencesSchema = z.object({
  days: z
    .array(
      z
        .object({
          start: LocalTimeSchema,
          end: LocalTimeSchema,
        })
        .refine((day) => day.start < day.end)
        .nullable(),
    )
    .length(7),
  bufferMin: z.number().int().min(0).max(120),
});
export type CalendarPreferences = z.infer<typeof CalendarPreferencesSchema>;

export const ProfileDataSchema = z.object({
  materials: z
    .array(
      z.object({
        id: z.string().uuid(),
        title: z.string().trim().min(1).max(90),
        body: z.string().max(8000),
      }),
    )
    .max(25)
    .optional(),
  calendar: CalendarPreferencesSchema.optional(),
  protocolTemplate: z
    .object({
      q1: z.string().max(2000),
      q2: z.string().max(2000),
      q3: z.string().max(2000),
      q4: z.string().max(2000),
      q5: z.string().max(2000),
    })
    .optional(),
  therapistName: z.string().max(120),
  practiceName: z.string().max(120),
  // Printed on the therapy agreement.
  practiceAddress: z.string().max(200).optional(),
  practicePhone: z.string().max(40).optional(),
  practiceEmail: z.string().max(120).optional(),
  practiceTaxId: z.string().max(40).optional(),
  practiceLicence: z.string().max(120).optional(),
  receiptSeries: z.string().max(8).optional(),
  therapyForm: z.string().max(160).optional(),
  inSupervision: z.boolean().optional(),
  // Section → the practice's own text. An empty one leaves the section out of the document.
  agreementText: z.record(z.string().max(40), z.string().max(4000)).optional(),
  // The version of the original text that was read and accepted.
  agreementReviewed: z.string().max(10).optional(),
  autoLockMin: AutoLockMinSchema,
  theme: ThemeSchema,
  // Keep old profiles and backups valid, and sync each choice independently. A look added in a
  // newer version falls back to the default instead of making the whole profile unreadable.
  palette: z.enum(PALETTES).optional().catch(undefined),
  design: z.enum(DESIGNS).optional().catch(undefined),
  density: z.enum(['comfortable', 'compact']).optional(),
  dossierSections: z.array(z.enum(DOSSIER_SECTIONS)).max(DOSSIER_SECTIONS.length).optional(),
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
