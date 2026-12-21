import { z } from 'zod';
import { Experiments } from './analytics.js';

export const RESOURCE_PAGES = {
  demo: '/ghid/demo',
  help: '/ghid/ajutor',
  updates: '/ghid/noutati',
  status: '/ghid/stare-serviciu',
  protocol: '/ghid/protocol-accpi',
  calendar: '/ghid/programari-psihoterapie',
  offline: '/ghid/dosare-offline',
  payments: '/ghid/evidenta-plati-psihoterapie',
  scales: '/ghid/scale-clinice-phq-9-gad-7',
  supervision: '/ghid/supervizare-psihoterapie',
} as const;
export type ResourceId = keyof typeof RESOURCE_PAGES;
export const resourceIds = Object.keys(RESOURCE_PAGES) as ResourceId[];
export function isResource(id: PageId): id is ResourceId {
  return Object.hasOwn(RESOURCE_PAGES, id);
}

/** Only these paths have public HTML, search metadata and traffic labels. */
export const PUBLIC_PAGES = {
  home: '/bun-venit',
  ...RESOURCE_PAGES,
  terms: '/termeni',
  privacy: '/confidentialitate',
  agreement: '/acord-prelucrare',
} as const;

export type PageId = keyof typeof PUBLIC_PAGES;
export const pageIds = Object.keys(PUBLIC_PAGES) as PageId[];

export function publicPage(path: string) {
  return path === '/' ? 'home' : pageIds.find((id) => PUBLIC_PAGES[id] === path);
}

// No free-form fields, URL, visitor or account identifiers. Only public screens may emit these.
export const siteActions = [
  'start_top',
  'start_bottom',
  'start_guide',
  'signin',
  'protection',
  'faq',
  'binder_protocol',
  'binder_programari',
  'binder_plati',
  'binder_scale',
  'binder_supervizare',
  'binder_securitate',
] as const;
export type SiteAction = (typeof siteActions)[number] | `view_${PageId}`;

const count = z.number().int().nonnegative();
export const SiteReport = z.object({
  today: z.string().date(),
  olderFlows: z.record(z.string().regex(/^flow_[a-q]{2,6}$/), count),
  accounts: z.object({
    total: count,
    verified: count,
    secured: count,
    day: count,
    week: count,
    month: count,
    dau: count.optional(),
    wau: count.optional(),
    mau: count.optional(),
  }),
  storage: z.object({ used: count, database: count, quota: count, nearQuota: count }).optional(),
  experiments: Experiments.optional(),
  release: z
    .string()
    .regex(/^[0-9]{8}[a-z]$/)
    .optional(),
  days: z.array(
    z.object({
      day: z.string().date(),
      metrics: z.record(z.string().regex(/^[a-z0-9_]{1,48}$/), count),
    }),
  ),
});
export type SiteReport = z.infer<typeof SiteReport>;

/** Short, unlinkable navigation segments. Only these screen classes may cross the wire. */
export const screens = {
  a: 'Prezentare',
  b: 'Ghid',
  c: 'Documente legale',
  d: 'Autentificare',
  e: 'Înregistrare',
  f: 'Verificare email',
  g: 'Configurare acces',
  h: 'Deblocare',
  i: 'Bibliotecă și Astăzi',
  j: 'Dosar',
  k: 'Protocol',
  l: 'Calendar',
  m: 'Rapoarte',
  n: 'Financiar',
  o: 'Setări',
  p: 'Backup',
  q: 'Recuperare',
} as const;
export type ScreenCode = keyof typeof screens;

// Separate from the historical flow vocabulary. Only these page labels can be shown live.
export const livePages = {
  ...screens,
  protocolGuide: 'Ghid ACCPI',
  calendarGuide: 'Ghid programări',
  offlineGuide: 'Ghid offline',
  terms: 'Termeni și condiții',
  privacy: 'Confidențialitate',
  agreement: 'Acord de prelucrare',
  profile: 'Profil',
  security: 'Securitate',
  account: 'Cont',
  server: 'Ce vede serverul',
  analytics: 'Statistici Terafolio',
} as const;
export type LivePage = keyof typeof livePages;
const livePage = z.custom<LivePage>(
  (value) => typeof value === 'string' && Object.hasOwn(livePages, value),
);
export const PresenceSignal = z
  .object({
    tab: z.string().uuid(),
    seq: z.number().int().positive().safe(),
    page: livePage.nullable(),
  })
  .strict();
export type PresenceSignal = z.infer<typeof PresenceSignal>;
const timedPage = z.object({
  page: livePage,
  // Null for a page that is no longer visible. Zero is a newly opened page.
  currentSeconds: count.nullable(),
  totalSeconds: count,
});
export const OnlineReport = z.object({
  online: z.array(
    z
      .object({
        number: z.number().int().positive(),
        kind: z.enum(['self', 'account', 'guest']),
        // Keep the list of visible pages for installations running the previous web build.
        pages: z.array(livePage).min(1),
        durations: z.array(timedPage).min(1),
      })
      .strict(),
  ),
});
export type OnlineReport = z.infer<typeof OnlineReport>;
export function validFlow(value: string) {
  if (!value.startsWith('flow_') || value.length < 7 || value.length > 11) return false;
  const steps = value.slice(5);
  return [...steps].every((ch, i) => Object.hasOwn(screens, ch) && ch !== steps[i - 1]);
}
