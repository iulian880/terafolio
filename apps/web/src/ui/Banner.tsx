import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icons';

export type BannerTone = 'info' | 'warning' | 'danger' | 'success';

export interface BannerProps {
  tone: BannerTone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

const TONE_ICON: Record<BannerTone, IconName> = {
  info: 'info',
  success: 'checkCircle',
  warning: 'alertTriangle',
  danger: 'alertCircle',
};

export function Banner({ tone, title, children, action, className }: BannerProps) {
  const classes = ['tf-banner', `tf-banner-${tone}`, className].filter(Boolean).join(' ');

  return (
    <div className={classes} role={tone === 'danger' ? 'alert' : 'status'}>
      <div className="tf-banner-main">
        <Icon name={TONE_ICON[tone]} className="tf-icon-sm tf-banner-icon" />
        <div className="tf-banner-content">
          {title ? <p className="tf-banner-title">{title}</p> : null}
          <div>{children}</div>
        </div>
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
