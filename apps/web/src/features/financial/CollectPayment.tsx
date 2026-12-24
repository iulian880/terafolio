import { useEffect, useRef, useState } from 'react';
import type { PaymentMethod } from '@terafolio/shared';
import { selectSession, useEntities, type SessionRecord } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Button, toast } from '../../ui';
import { pulse } from '../../ui/haptics';
import './collect-payment.css';

const f = t.financial;
const METHODS = ['cash', 'card', 'transfer'] as const satisfies readonly PaymentMethod[];
export const money = (amount: number) => amount.toLocaleString('ro-RO') + ' ' + t.library.currency;

/** Sessions still waiting for their payment, the oldest first. One that runs today is not owed yet. */
export function unpaidSessions(sessions: readonly SessionRecord[], today = todayIsoDate()) {
  return sessions
    .filter(
      ({ data, deletedHlc }) =>
        deletedHlc === null &&
        (data.status === 'finalizata' || data.date < today) &&
        data.paymentStatus === 'neplatita' &&
        data.paymentAmount > 0,
    )
    .sort(
      (a, b) => a.data.date.localeCompare(b.data.date) || a.data.protocolNo - b.data.protocolNo,
    );
}

export function collectPayment(id: string, paymentMethod: PaymentMethod) {
  const state = useEntities.getState();
  const session = selectSession(state, id);
  if (!vault.isUnlocked() || session?.data.paymentStatus !== 'neplatita') return;
  const epoch = vault.epoch;
  state.put('session', id, { paymentStatus: 'platita', paymentMethod });
  pulse();
  toast(f.collect.done(money(session.data.paymentAmount), f.methods[paymentMethod]), {
    tone: 'success',
    durationMs: 8000,
    action: {
      label: f.collect.undo,
      onClick: () => {
        const live = selectSession(useEntities.getState(), id)?.data;
        if (!vault.isUnlocked() || vault.epoch !== epoch) return;
        // Another device may have corrected the payment in the meantime; keep its answer.
        if (live?.paymentStatus !== 'platita' || live.paymentMethod !== paymentMethod) return;
        useEntities
          .getState()
          .put('session', id, { paymentStatus: 'neplatita', paymentMethod: null });
      },
    },
  });
}

/** Two taps: „Încasează”, then how it was paid. */
export function CollectPayment({ session, label }: { session: SessionRecord; label: string }) {
  const [choosing, setChoosing] = useState(false);
  const group = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (choosing) group.current?.querySelector('button')?.focus();
  }, [choosing]);
  if (!choosing)
    return (
      <Button
        size="sm"
        className="collect-start"
        aria-label={f.collect.start + ' · ' + label}
        onPress={() => setChoosing(true)}
      >
        {f.collect.start}
      </Button>
    );
  return (
    <span
      ref={group}
      className="collect-methods"
      role="group"
      aria-label={f.collect.method + ' · ' + label}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setChoosing(false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setChoosing(false);
      }}
    >
      {METHODS.map((method) => (
        <button key={method} type="button" onClick={() => collectPayment(session.id, method)}>
          {f.methods[method]}
        </button>
      ))}
    </span>
  );
}
