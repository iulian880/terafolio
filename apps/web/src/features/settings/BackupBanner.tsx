import { useEffect, useState } from 'react';
import { PROFILE_ID } from '@terafolio/shared';
import { Link } from 'react-router';
import { getLastBackupAt, isBackupStale } from '../../local/backup';
import { localDb } from '../../local/db';
import { useEntities } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { t } from '../../text/ro';
import { Banner, Button, Icon } from '../../ui';

const b = t.backup;
const SNOOZE_KEY = 'backupBannerSnoozedUntil';
const SNOOZE_DAYS = 7;

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

type State = { kind: 'hidden' } | { kind: 'never' } | { kind: 'stale' };

/** Reminds the therapist to export a backup when the last one is older than 30 days. */
export function BackupBanner() {
  const hasClients = useEntities((s) =>
    [...s.records.values()].some((r) => r.kind === 'client' && r.deletedHlc === null),
  );
  const [state, setState] = useState<State>({ kind: 'hidden' });
  // Re-read when a backup made on another device syncs into the profile.
  const syncedBackupAt = useEntities((s) => {
    const profile = s.records.get(PROFILE_ID);
    return profile?.kind === 'profile' ? (profile.data.lastBackupAt ?? null) : null;
  });

  useEffect(() => {
    let live = true;
    void (async () => {
      const today = todayIsoDate();
      const [last, snooze] = await Promise.all([getLastBackupAt(), localDb.meta.get(SNOOZE_KEY)]);
      if (!live) return;
      const snoozed = typeof snooze?.value === 'string' && snooze.value > today;
      if (!hasClients || snoozed || !isBackupStale(last, today)) setState({ kind: 'hidden' });
      else setState({ kind: last ? 'stale' : 'never' });
    })();
    return () => {
      live = false;
    };
  }, [hasClients, syncedBackupAt]);

  if (state.kind === 'hidden') return null;
  return (
    <Banner
      className="tf-backup-reminder"
      tone="warning"
      action={
        <div className="actions">
          <Link to="/setari/backup" className="tf-btn tf-btn-secondary tf-btn-sm">
            {b.bannerAction}
          </Link>
          <Button
            variant="ghost"
            aria-label={b.bannerSnooze}
            size="sm"
            onPress={() => {
              setState({ kind: 'hidden' });
              void localDb.meta.put({
                key: SNOOZE_KEY,
                value: addDays(todayIsoDate(), SNOOZE_DAYS),
              });
            }}
          >
            <Icon name="x" className="tf-icon-sm" />
          </Button>
        </div>
      }
    >
      {state.kind === 'stale' ? b.bannerStale : b.bannerNever}
    </Banner>
  );
}
