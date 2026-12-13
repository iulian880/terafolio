import { useEffect, useState } from 'react';
import { hasPin } from '../../local/pin';
import { useSaveStatus } from '../../local/save-queue';
import { useSyncStatus } from '../../sync/status';
import { t } from '../../text/ro';
import { useSession } from '../auth/auth-state';

const s = t.settings;

/** Account security at a glance, from real state only (unknown values say so). */
export function SecurityStatus() {
  const me = useSession((state) => state.me);
  const [pin, setPin] = useState<boolean>();
  useEffect(() => {
    let live = true;
    void hasPin().then((value) => live && setPin(value));
    return () => {
      live = false;
    };
  }, []);
  const totp = !me
    ? s.unknown
    : me.pendingTotpReset
      ? s.resetScheduled
      : me.totpEnabled
        ? s.active
        : s.inactive;
  const rows: [string, string, boolean][] = [
    [s.statusTotp, totp, !!me?.totpEnabled && !me.pendingTotpReset],
    [
      s.statusRecovery,
      !me ? s.unknown : me.recoverySet ? s.configured : s.missing,
      !!me?.recoverySet,
    ],
    [s.statusPin, pin === undefined ? '—' : pin ? s.pinSet : s.pinUnset, !!pin],
    [s.statusCrypto, s.statusCryptoValue, true],
  ];
  return (
    <section className="security-status" aria-labelledby="security-status-title">
      <h2 id="security-status-title">{s.statusTitle}</h2>
      <dl>
        {rows.map(([label, value, ok]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd data-ok={ok}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Whether edits are safe: saved locally, and how far the encrypted sync got. */
export function SaveBadge() {
  const { state, pending } = useSyncStatus();
  const save = useSaveStatus();
  const [label, tone] =
    save.state === 'error'
      ? [s.badge.saveError, 'danger']
      : save.pending
        ? [s.badge.saving, 'pending']
        : state === 'offline'
          ? [s.badge.offline(pending), 'pending']
          : state === 'error'
            ? [s.badge.syncError, 'danger']
            : state === 'syncing' || pending
              ? [s.badge.syncing, 'pending']
              : [s.badge.synced, 'ok'];
  return (
    <span className="save-badge" data-tone={tone}>
      {label}
    </span>
  );
}
