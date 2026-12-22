import { t } from '../text/ro';
import type { IconName } from '../ui/Icons';

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly to: string;
}

/** The first screen after unlocking. */
export const HOME_PATH = '/astazi';

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'astazi',
    label: t.nav.astazi,
    icon: 'today',
    to: HOME_PATH,
  },
  {
    id: 'calendar',
    label: t.nav.calendar,
    icon: 'calendar',
    to: '/calendar',
  },
  {
    id: 'biblioteca',
    label: t.nav.biblioteca,
    icon: 'library',
    to: '/biblioteca',
  },
  {
    id: 'rapoarte',
    label: t.nav.rapoarte,
    icon: 'barChart',
    to: '/rapoarte',
  },
  {
    id: 'setari',
    label: t.nav.setari,
    icon: 'settings',
    to: '/setari',
  },
] as const;
