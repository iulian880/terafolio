import { useCommandPalette } from '../features/command/CommandPalette';
import type { ReactNode } from 'react';
import { AppShell } from './AppShell';
import { SyncIndicator } from './SyncIndicator';
import { useMediaQuery } from './useMediaQuery';
import { Banner } from '../ui';
import { useSaveStatus } from '../local/save-queue';
import { lock } from '../features/auth/auth-state';
import { PendingTotpResetBanner } from '../features/recovery/PendingTotpResetBanner';
import { BackupBanner } from '../features/settings/BackupBanner';
import { usePreferences } from '../features/settings/ProfileScreen';

export interface WorkspaceShellProps {
  children: ReactNode;
  focusMode?: boolean;
  onToggleFocus?: () => void;
  headerExtra?: ReactNode;
  sidebarExtra?: ReactNode;
  bannerExtra?: ReactNode;
}

export function WorkspaceShell({
  children,
  focusMode = false,
  onToggleFocus,
  headerExtra,
  sidebarExtra,
  bannerExtra,
}: WorkspaceShellProps) {
  const error = useSaveStatus((s) => s.message);
  const desktop = useMediaQuery('(min-width: 1024px)');
  usePreferences();
  const command = useCommandPalette(focusMode, onToggleFocus);

  return (
    <AppShell
      focusMode={focusMode}
      onLockNow={() => void lock()}
      sidebarExtra={
        <>
          {command.trigger}
          <SyncIndicator />
          {sidebarExtra}
        </>
      }
      headerExtra={
        desktop ? (
          (headerExtra ?? null)
        ) : (
          <>
            {headerExtra}
            {command.trigger}
            <SyncIndicator mobile />
          </>
        )
      }
      banner={
        <>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <PendingTotpResetBanner />
          <BackupBanner />
          {bannerExtra}
        </>
      }
    >
      {children}
      {command.overlay}
    </AppShell>
  );
}
