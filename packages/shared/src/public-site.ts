import { z } from 'zod';

/** Only these paths have public HTML, search metadata and traffic labels. */
export const PUBLIC_PAGES = {
  home: '/bun-venit',
  protocol: '/ghid/protocol-accpi',
  calendar: '/ghid/programari-psihoterapie',
  offline: '/ghid/dosare-offline',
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
  }),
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
  i: 'Bibliotecă',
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
export function validFlow(value: string) {
  if (!value.startsWith('flow_') || value.length < 7 || value.length > 11) return false;
  const steps = value.slice(5);
  return [...steps].every((ch, i) => Object.hasOwn(screens, ch) && ch !== steps[i - 1]);
}
