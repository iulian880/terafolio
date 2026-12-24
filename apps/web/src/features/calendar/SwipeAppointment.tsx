import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ExpandedOccurrence } from '@terafolio/shared';
import { selectClient, useEntities } from '../../local/entities';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { fmtDate, t } from '../../text/ro';
import { Button, Dialog, Icon } from '../../ui';
import { pulse } from '../../ui/haptics';
import { formatAppointmentClient } from './calendar-utils';
import { deleteWithUndo } from './delete-with-undo';

const isOpen = (el: HTMLElement) => el.scrollLeft > (el.scrollWidth - el.clientWidth) / 2;

type Props = { occurrence: ExpandedOccurrence; children: ReactNode };

// Native scroll snapping lets the browser distinguish a horizontal swipe
// from scrolling down the agenda. A swipe alone never deletes anything.
export function SwipeAppointment({ occurrence, children }: Props) {
  const row = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);
  const [pending, setPending] = useState<ExpandedOccurrence | null>(null);
  const client = useEntities((state) => pending && selectClient(state, pending.clientId));
  const hidden = useNamesHidden();

  function close() {
    row.current?.scrollTo({ left: 0 });
  }

  useEffect(() => {
    if (!revealed || pending) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && !row.current?.contains(event.target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [revealed, pending]);

  function dismiss() {
    setPending(null);
    close();
  }

  function confirm() {
    if (!pending) return;
    deleteWithUndo(pending);
    dismiss();
  }

  return (
    <>
      <div
        ref={row}
        className="tf-appt-swipe"
        data-revealed={revealed || undefined}
        onScroll={(event) => {
          const open = isOpen(event.currentTarget);
          if (open !== revealed) {
            setRevealed(open);
            if (open) pulse();
          }
        }}
      >
        <div
          className="tf-appt-face"
          onClickCapture={(event) => {
            if (!revealed || event.detail === 0 || !row.current) return;
            // The row can be back in place without a last scroll event to say so.
            if (!isOpen(row.current)) return setRevealed(false);
            event.stopPropagation();
            close();
          }}
        >
          {children}
        </div>
        <button
          type="button"
          className="tf-appt-delete"
          inert={!revealed}
          aria-label={t.calendar.actions.delete}
          onClick={() => setPending(occurrence)}
        >
          <Icon name="trash" />
          {t.common.delete}
        </button>
      </div>
      {pending && (
        <Dialog
          isOpen
          size="sm"
          title={t.calendar.actions.delete}
          onOpenChange={dismiss}
          footer={
            <>
              <Button onPress={dismiss}>{t.common.cancel}</Button>
              <Button variant="danger" onPress={confirm}>
                {t.common.delete}
              </Button>
            </>
          }
        >
          <p className="tf-appt-delete-details">
            {client && <strong>{formatAppointmentClient(visibleClient(client, hidden))}</strong>}
            <span>
              {fmtDate(pending.effectiveDate)} · {pending.startTime}–{pending.endTime}
            </span>
          </p>
          <p>
            {pending.isRecurring
              ? t.calendar.confirmDeleteOccurrence
              : t.calendar.confirmDeleteAppointment}
          </p>
          {pending.sessionId && <p>{t.calendar.keepProtocol}</p>}
        </Dialog>
      )}
    </>
  );
}
