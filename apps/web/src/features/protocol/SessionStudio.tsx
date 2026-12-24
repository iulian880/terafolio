import { useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  addDaysIso,
  DEFAULT_APPOINTMENT_TZ,
  type SessionData,
  type PaymentStatus,
  type PaymentMethod,
} from '@terafolio/shared';
import {
  type ClientRecord,
  selectSession,
  selectAppointmentsForClient,
  useEntities,
} from '../../local/entities';
import { useFound } from '../../lib/found';
import { saveQueue } from '../../local/save-queue';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { fmtDate, t } from '../../text/ro';
import { AutoGrowTextarea, Button, Icon, Sheet, toast } from '../../ui';
import { pulse } from '../../ui/haptics';
import { collectOccurrencesInRange, shiftMonthIso } from '../calendar/calendar-utils';
import { Dictation } from './Dictation';
import { AppointmentSheet } from '../calendar/AppointmentSheet';
import './session-studio.css';

type Timer = SessionData['timer'];
export function elapsedMs(timer: Timer, now: number) {
  return (timer?.elapsed ?? 0) + (timer?.since == null ? 0 : Math.max(0, now - timer.since));
}
const two = (n: number) => String(n).padStart(2, '0');
export function clockLabel(ms: number) {
  const s = Math.floor(ms / 1000);
  return (
    (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + two(Math.floor(s / 60) % 60) + ':' + two(s % 60)
  );
}
const roTime = new Intl.DateTimeFormat('ro-RO', {
  timeZone: DEFAULT_APPOINTMENT_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
type Props = { id: string; data: SessionData; client: ClientRecord };
export function SessionStudio({
  id,
  data,
  client,
  name,
  busy,
  focus,
  end,
  setEnd,
  back,
  more,
}: Omit<Props, 'client'> & {
  client: ClientRecord | undefined;
  name: string;
  busy: boolean;
  focus: boolean;
  end: boolean;
  setEnd: (value: boolean) => void;
  back: ReactNode;
  more: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [notes, setNotes] = useState(false);
  const { found, key, mark } = useFound();
  const [opened, setOpened] = useState<string>();
  if (found?.field === 'noteDraft' && opened !== key) {
    setOpened(key);
    setNotes(true);
  }

  const active = data.timer?.since != null && data.status === 'in_lucru';
  const elapsed = elapsedMs(data.timer, now);
  const total = data.durationMin * 60_000;
  useEffect(() => {
    if (!active) return;
    const update = () => setNow(Date.now());
    const handle = setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(handle);
      document.removeEventListener('visibilitychange', update);
    };
  }, [active]);
  const epoch = vault.epoch;
  function change(patch: Pick<Partial<SessionData>, 'noteDraft' | 'timer'>) {
    const store = useEntities.getState();
    if (
      busy ||
      epoch !== vault.epoch ||
      !vault.isUnlocked() ||
      selectSession(store, id)?.data.status !== 'in_lucru'
    )
      return;
    store.put('session', id, patch);
  }
  function toggle() {
    const time = Date.now();
    setNow(time);
    pulse();
    change({ timer: { since: active ? null : time, elapsed: elapsedMs(data.timer, time) } });
  }
  const running = data.status === 'in_lucru';
  const label = active ? 'Pauză' : data.timer ? 'Continuă' : 'Pornește';
  return (
    <>
      <section className="studio-bar" aria-label="Instrumente de ședință" data-focus={focus}>
        {back}
        <span className="studio-title">
          <strong>{name}</strong> Ședința {data.sessionNo}
        </span>
        <div className="studio-clock" data-end={elapsed >= total} data-active={active}>
          {running ? (
            <button
              className="studio-play"
              type="button"
              aria-label={label + ' cronometrul'}
              onClick={toggle}
              disabled={busy}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                <path
                  fill="currentColor"
                  d={active ? 'M3 2H6V14H3ZM10 2H13V14H10Z' : 'M3 1L14 8L3 15Z'}
                />
              </svg>
              <strong>{data.timer ? clockLabel(elapsed) : data.durationMin + ' min'}</strong>
            </button>
          ) : (
            <strong>Încheiată{data.timer ? ' · ' + clockLabel(elapsed) : ''}</strong>
          )}
        </div>
        <div className="studio-actions">
          {(running || data.noteDraft?.trim()) && (
            <button
              type="button"
              aria-label="Notițe"
              aria-expanded={notes}
              data-filled={!!data.noteDraft?.trim() || undefined}
              onClick={() => setNotes(!notes)}
            >
              <Icon name="edit" />
              <span>Notițe</span>
            </button>
          )}
          <button
            type="button"
            aria-label={t.protocol.menu}
            title={t.protocol.menu}
            aria-haspopup="dialog"
            onClick={more}
          >
            <Icon name="more" />
          </button>
          {running && client && (
            <button
              type="button"
              className="studio-complete"
              onClick={() => setEnd(true)}
              disabled={busy}
            >
              Încheie
            </button>
          )}
        </div>
        {data.timer && running && (
          <progress value={Math.min(total, elapsed)} max={total} aria-label="Timp parcurs" />
        )}
      </section>
      {notes && (
        <section className="studio-notes">
          <AutoGrowTextarea
            label="Notițe rapide"
            value={data.noteDraft ?? ''}
            onChange={(noteDraft) => change({ noteDraft })}
            mark={mark('noteDraft', data.noteDraft ?? '')}
            rows={3}
            maxLength={8000}
            readOnly={!running}
            description="Rămân în ședință și nu apar în PDF-ul ACCPI."
          />
          {running && !end && !busy && <Dictation id={id} />}
        </section>
      )}
      {end && client && (
        <Checkout id={id} client={client} data={data} close={() => setEnd(false)} />
      )}
    </>
  );
}
const statusOptions = ['platita', 'neplatita', 'pro_bono'] as const;
const methodOptions = ['cash', 'card', 'transfer'] as const;
type Receipt = Pick<
  SessionData,
  'paymentStatus' | 'paymentAmount' | 'paymentMethod' | 'finalizedAt'
>;
function matchesReceipt(data: SessionData, intent: Receipt) {
  return (
    data.status === 'finalizata' &&
    data.finalizedAt === intent.finalizedAt &&
    data.paymentStatus === intent.paymentStatus &&
    data.paymentMethod === intent.paymentMethod &&
    data.paymentAmount === intent.paymentAmount
  );
}
function Checkout({ id, client, data, close }: Props & { close: () => void }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<PaymentStatus>(data.paymentStatus);
  const [method, setMethod] = useState<PaymentMethod>(data.paymentMethod ?? 'cash');
  const [amount, setAmount] = useState(String(data.paymentAmount));
  const [schedule, setSchedule] = useState(false);
  const [booking, setBooking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [initial] = useState(data);
  const [epoch] = useState(vault.epoch);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const current = () => mounted.current && vault.isUnlocked() && vault.epoch === epoch;
  const [intent, setIntent] = useState<Receipt>();
  const [diverged, setDiverged] = useState(false);
  const state = useEntities.getState();
  const [opened] = useState(() => new Date());
  const today = todayIsoDate(opened);
  const now = roTime.format(opened);
  const all = collectOccurrencesInRange(
    selectAppointmentsForClient(state, client.id),
    new Map([[client.id, client]]),
    today,
    addDaysIso(today, 365),
  );
  const upcoming = all.find(
    (o) =>
      o.sessionId !== id &&
      (o.status === 'confirmata' || o.status === 'programata') &&
      (o.effectiveDate > today || o.startTime > now),
  );
  const original =
    all.find((o) => o.sessionId === id) ??
    (data.appointmentId
      ? collectOccurrencesInRange(
          selectAppointmentsForClient(state, client.id).filter((a) => a.id === data.appointmentId),
          new Map([[client.id, client]]),
          data.date,
          data.date,
        ).find((o) => o.sessionId === id)
      : undefined);
  const nextDate =
    client.data.frequency === 'lunar'
      ? shiftMonthIso(data.date, 1)
      : addDaysIso(data.date, client.data.frequency === 'bilunar' ? 14 : 7);
  const invalid = status !== 'pro_bono' && (!/^\d+$/.test(amount) || Number(amount) > 100000);
  const changed =
    !busy &&
    (diverged ||
      (intent
        ? !matchesReceipt(data, intent)
        : data.status !== 'in_lucru' ||
          data.paymentStatus !== initial.paymentStatus ||
          data.paymentMethod !== initial.paymentMethod ||
          data.paymentAmount !== initial.paymentAmount));
  const goBack = () => {
    if (current()) {
      close();
      void navigate('/biblioteca/' + client.id);
    }
  };
  async function finish() {
    if (invalid || changed || pending.current || !current()) return;
    const store = useEntities.getState();
    const live = selectSession(store, id);
    if (!live || live.conflicts.length) {
      toast('Rezolvă diferențele de sincronizare înainte de încheiere.', { tone: 'warning' });
      return;
    }
    if (intent ? !matchesReceipt(live.data, intent) : live.data !== data) {
      toast('Ședința s-a schimbat. Verifică din nou datele.', { tone: 'warning' });
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const at = Date.now();
      const receipt = intent ?? {
        finalizedAt: at,
        paymentAmount: status === 'pro_bono' ? data.paymentAmount : Number(amount),
        paymentMethod: status === 'platita' ? method : null,
        paymentStatus: status,
      };
      if (!intent) {
        store.put('session', id, {
          ...receipt,
          status: 'finalizata',
          ...(data.timer ? { timer: { since: null, elapsed: elapsedMs(data.timer, at) } } : {}),
        });
        setIntent(receipt);
      }
      await saveQueue.flush();
      if (!current()) return;
      if (saveQueue.has(id)) throw Error('pending');
      const saved = selectSession(useEntities.getState(), id);
      if (!saved || saved.conflicts.length || !matchesReceipt(saved.data, receipt)) {
        setDiverged(true);
        return;
      }
      pulse();
      if (schedule) {
        setBooking(true);
        return;
      }
      toast('Ședința a fost încheiată.', { tone: 'success' });
      goBack();
    } catch {
      if (current()) setFailed(true);
    } finally {
      pending.current = false;
      if (current()) setBusy(false);
    }
  }
  if (booking)
    return (
      <AppointmentSheet
        isOpen
        defaultClientId={client.id}
        defaultDate={nextDate > today ? nextDate : addDaysIso(today, 1)}
        defaultStartTime={original?.startTime ?? '10:00'}
        onOpenChange={(open) => {
          if (!open) goBack();
        }}
      />
    );
  return (
    <Sheet
      isOpen
      title="Încheie ședința"
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
      isDismissable={!busy}
    >
      <div className="checkout">
        <div className="checkout-summary">
          <strong>
            {client.data.code} · Ședința {data.sessionNo}
          </strong>
          <span>
            {fmtDate(data.date)}
            {data.timer ? ' · ' + clockLabel(elapsedMs(data.timer, opened.getTime())) : ''}
          </span>
        </div>
        {failed && !changed ? (
          <p role="alert">Salvarea nu a fost confirmată. Reîncearcă înainte să închizi.</p>
        ) : changed ? (
          <p role="alert">Ședința s-a schimbat pe alt dispozitiv. Închide și verifică datele.</p>
        ) : (
          <>
            <div
              className="segments"
              data-glide="checkout"
              role="group"
              aria-label={t.financial.fields.status}
            >
              {statusOptions.map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={status === value}
                  onClick={() => setStatus(value)}
                  disabled={busy}
                >
                  {t.financial.status[value]}
                </button>
              ))}
            </div>
            {status === 'platita' && (
              <div
                className="segments"
                data-glide="checkout-method"
                role="group"
                aria-label={t.financial.collect.method}
              >
                {methodOptions.map((value) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={method === value}
                    onClick={() => setMethod(value)}
                    disabled={busy}
                  >
                    {t.financial.methods[value]}
                  </button>
                ))}
              </div>
            )}
            {status !== 'pro_bono' && (
              <label className="tf-field">
                <span className="tf-label">Sumă (RON)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  className="tf-input"
                  value={amount}
                  aria-invalid={invalid}
                  onChange={(e) => setAmount(e.target.value)}
                  disabled={busy}
                />
              </label>
            )}
            {invalid && <p role="alert">Introdu un număr întreg între 0 și 100.000.</p>}
            {upcoming && (
              <p className="checkout-existing">
                <Icon name="calendar" />
                Deja programat pe {fmtDate(upcoming.effectiveDate)}, la {upcoming.startTime}.
              </p>
            )}
            <label className="checkout-schedule">
              <input
                type="checkbox"
                checked={schedule}
                disabled={busy}
                onChange={(e) => setSchedule(e.target.checked)}
              />
              {upcoming ? 'Adaugă încă o programare' : 'Programează următoarea ședință'}
            </label>
          </>
        )}
        <Button
          variant="primary"
          isDisabled={busy || invalid || changed}
          onPress={() => void finish()}
        >
          {busy
            ? 'Se salvează…'
            : failed
              ? 'Reîncearcă'
              : schedule
                ? 'Încheie și alege ora'
                : 'Încheie și revino la dosar'}
        </Button>
      </div>
    </Sheet>
  );
}
