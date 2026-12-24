import type { AuditEvent } from '@terafolio/shared';
import { useCallback, useEffect, useId, useState } from 'react';
import { fmtDateTime, t } from '../../text/ro';
import { Banner, Button } from '../../ui';
import { listAudit } from './account-api';
import { describeUserAgent } from './user-agent';

const a = t.security.audit;

export function AuditLogPanel() {
  const [events, setEvents] = useState<AuditEvent[]>();
  const [failed, setFailed] = useState(false);
  const titleId = useId();

  const load = useCallback(async () => {
    try {
      setEvents(await listAudit());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  return (
    <section className="stack tf-account-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>{a.title}</h2>
      <p className="muted">{a.description}</p>
      {failed && (
        <Banner
          tone="warning"
          action={
            <Button variant="secondary" onPress={() => void load()}>
              {t.common.retry}
            </Button>
          }
        >
          {a.loadError}
        </Banner>
      )}
      {events && events.length === 0 && <p className="muted">{a.empty}</p>}
      {events && events.length > 0 && (
        <ol className="ledger tf-account-list" aria-label={a.title}>
          {events.map((event, index) => (
            <li key={`${event.createdAt}-${index}`} className="tf-account-item">
              <span className="ledger-text">
                <strong>{a.types[event.type]}</strong>
                <small>
                  <time dateTime={event.createdAt}>{fmtDateTime(event.createdAt)}</time> ·{' '}
                  {describeUserAgent(event.userAgent)} · {event.ipTrunc}
                </small>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
