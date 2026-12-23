import { useState } from 'react';
import { selectClient, useEntities } from '../../local/entities';
import { listed } from '../../text/ro';
import { Icon, Sheet } from '../../ui';
import { describeReply, replyOf, risksOf, useWaitingReplies, type WaitingReply } from './inbox';
import { riskOf, SCALE_SHORT_LABELS } from '../scales/labels';
import { received } from './labels';
import { PortalManager } from './PortalManager';

/** Replies wait on the first screen until the therapist says they were read. */
export function PatientReplies({ who }: { who: (clientId: string) => string | undefined }) {
  const waiting = useWaitingReplies();
  const [open, setOpen] = useState<WaitingReply>();
  const client = useEntities((state) => open && selectClient(state, open.recordId));
  const close = () => setOpen(undefined);
  return (
    <>
      {waiting.length > 0 && (
        <section className="day-replies" aria-labelledby="day-replies-title">
          <h2 id="day-replies-title">Răspunsuri de la pacienți ({waiting.length})</h2>
          {waiting.map((item) => {
            const sentAt = replyOf(item)?.sentAt;
            const risk = listed(
              risksOf(item).map(
                ({ scale }) => `întrebarea ${riskOf(scale)?.no} din ${SCALE_SHORT_LABELS[scale]}`,
              ),
            );
            return (
              <button
                type="button"
                className="day-row"
                data-risk={!!risk || undefined}
                key={item.recordId}
                onClick={() => setOpen(item)}
              >
                <span>
                  <strong>{who(item.recordId)}</strong>{' '}
                  {risk && (
                    <b className="day-risk">
                      <Icon name="alertCircle" />
                      Semnal de risc la {risk}
                    </b>
                  )}{' '}
                  <small>{describeReply(item)}</small>
                </span>{' '}
                {sentAt && <time dateTime={sentAt}>{received(sentAt)}</time>}
                <Icon name="chevronRight" />
              </button>
            );
          })}
        </section>
      )}
      {open && client && client.deletedHlc === null && (
        <Sheet
          isOpen
          title={who(client.id) ?? client.data.code}
          onOpenChange={(next) => {
            if (!next) close();
          }}
        >
          <PortalManager key={open.iv} client={client} opened={{ info: open.info, close }} />
        </Sheet>
      )}
    </>
  );
}
