import { t } from '../text/ro';
import type { IconName } from '../ui/Icons';

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly to: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'biblioteca',
    label: t.nav.biblioteca,
    icon: 'library',
    to: '/biblioteca',
  },
  {
    id: 'setari',
    label: t.nav.setari,
    icon: 'settings',
    to: '/setari',
  },
] as const;
