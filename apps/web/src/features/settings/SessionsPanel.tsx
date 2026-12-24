import type { SessionInfo } from '@terafolio/shared';
import { useCallback, useEffect, useId, useState } from 'react';
import { fmtDateTime, t } from '../../text/ro';
import { Banner, Button, Dialog, toast } from '../../ui';
import { listSessions, revokeOtherSessions, revokeSession } from './account-api';
import { describeUserAgent } from './user-agent';

const s = t.security.sessions;
type Pending = { kind: 'one'; session: SessionInfo } | { kind: 'others' };

export function SessionsPanel() {
  const [sessions, setSessions] = useState<SessionInfo[]>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Pending>();
  const [busy, setBusy] = useState(false);
  const titleId = useId();

  const load = useCallback(async () => {
    try {
      setSessions(await listSessions());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function confirm() {
    if (!pending || busy) return;
    setBusy(true);
    try {
      if (pending.kind === 'one') {
        await revokeSession(pending.session.id);
        toast(s.revoked, { tone: 'success' });
      } else {
        toast(s.revokedOthers(await revokeOtherSessions()), { tone: 'success' });
      }
      setPending(undefined);
      await load();
    } catch {
      toast(t.errors.unknown, { tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack tf-account-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>{s.title}</h2>
      <p className="muted">{s.description}</p>
      {failed && (
        <Banner
          tone="warning"
          action={
            <Button variant="secondary" onPress={() => void load()}>
              {t.common.retry}
            </Button>
          }
        >
          {s.loadError}
        </Banner>
      )}
      {sessions && (
        <ul className="ledger tf-account-list" aria-label={s.title}>
          {sessions.map((session) => {
            const device = describeUserAgent(session.userAgent);
            return (
              <li key={session.id} className="tf-account-item">
                <span className="ledger-text">
                  <strong>{device}</strong>
                  <small>
                    {s.lastSeen(fmtDateTime(session.lastSeenAt))} · {s.ip(session.ipTrunc)}
                    {session.rememberDevice && ' · ' + s.remembered[session.rememberDevice]}
                  </small>
                </span>
                {session.current ? (
                  <span className="ledger-state">{s.thisDevice}</span>
                ) : (
                  <Button
                    variant="secondary"
                    aria-label={s.revokeLabel(device)}
                    onPress={() => setPending({ kind: 'one', session })}
                  >
                    {s.revoke}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {sessions && sessions.length > 1 && (
        <div className="actions">
          <Button variant="secondary" onPress={() => setPending({ kind: 'others' })}>
            {s.revokeOthers}
          </Button>
        </div>
      )}
      <Dialog
        isOpen={pending !== undefined}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(undefined);
        }}
        title={pending?.kind === 'others' ? s.revokeOthers : s.revokeTitle}
        footer={
          <>
            <Button variant="secondary" onPress={() => setPending(undefined)}>
              {t.common.cancel}
            </Button>
            <Button variant="danger" isDisabled={busy} onPress={() => void confirm()}>
              {pending?.kind === 'others' ? s.revokeOthersConfirm : s.revoke}
            </Button>
          </>
        }
      >
        <p>
          {pending?.kind === 'one'
            ? s.revokeDescription(describeUserAgent(pending.session.userAgent))
            : s.revokeOthersDescription}
        </p>
      </Dialog>
    </section>
  );
}
