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
    id: 'setari',
    label: t.nav.setari,
    icon: 'settings',
    to: '/setari',
  },
] as const;
