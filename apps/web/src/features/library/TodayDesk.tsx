import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { expandAppointmentOccurrences, type ExpandedOccurrence } from '@dc/shared';
import {
  type ClientRecord,
  type SessionRecord,
  selectAppointment,
  selectAppointments,
  selectClient,
  selectSession,
  useEntities,
} from '../../local/entities';
import { vault } from '../../local/vault';
import { markAttendanceAndOpenProtocol } from '../../local/appointments';
import { collectOccurrencesInRange } from '../calendar/calendar-utils';
import { Button, Icon, Sheet, toast } from '../../ui';
import { t, fmtDate, fmtCount } from '../../text/ro';
import './today-desk.css';

const widgets = ['Următoarea ședință', 'Protocoale în lucru', 'De încasat'];
const key = 'dc.today.widgets';
function load() {
  try {
    const values = localStorage.getItem(key);
    if (values) return widgets.map((_, i) => values[i] !== '0');
  } catch {
    /* optional device preference */
  }
  return widgets.map(() => true);
}
const weekday = new Intl.DateTimeFormat('ro-RO', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
type Props = {
  today: string;
  clients: Map<string, ClientRecord>;
  sessions: SessionRecord[];
  next: { id: string; start: string; end?: string } | undefined;
  close: () => void;
  hidden: boolean;
  unpaid: number;
};

// Sync may move or cancel a single occurrence while a protocol number is being reserved.
function appointmentStillMatches(occ: ExpandedOccurrence, known: Set<string>) {
  const state = useEntities.getState();
  const row = selectAppointment(state, occ.appointmentId);
  if (!row || selectClient(state, occ.clientId)?.deletedHlc !== null) return false;
  const selected = expandAppointmentOccurrences(
    row.id,
    row.data,
    occ.effectiveDate,
    occ.effectiveDate,
  ).find((item) => item.originalDate === occ.originalDate);
  if (
    !selected ||
    selected.clientId !== occ.clientId ||
    selected.isRecurring !== occ.isRecurring ||
    selected.startTime !== occ.startTime ||
    selected.durationMin !== occ.durationMin
  )
    return false;
  const linked = selected.sessionId && selectSession(state, selected.sessionId);
  if (linked && linked.data.clientId !== occ.clientId) return false;
  if (selected.status === occ.status && selected.sessionId === occ.sessionId) {
    // The local service creates a session before attaching it to this occurrence.
    // Never accept another device's newly attached protocol as our write.
    for (const entry of state.records.values()) {
      if (
        entry.kind === 'session' &&
        entry.deletedHlc === null &&
        entry.data.appointmentId === occ.appointmentId &&
        entry.data.clientId === occ.clientId &&
        (!occ.isRecurring || entry.data.date === occ.effectiveDate)
      )
        known.add(entry.id);
    }
    return true;
  }
  return Boolean(selected.status === 'efectuata' && linked && known.has(linked.id));
}

export function TodayDesk({ today, clients, sessions, next, close, hidden, unpaid }: Props) {
  const [show, setShow] = useState(load);
  const [draftLimit, setDraftLimit] = useState(8);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const navigate = useNavigate();
  const records = useEntities((state) => state.records);
  const day = useMemo(
    () => collectOccurrencesInRange(selectAppointments({ records }), clients, today, today),
    [records, clients, today],
  );
  const drafts = useMemo(
    () =>
      sessions
        .filter(
          (s) =>
            s.deletedHlc === null &&
            s.data.status === 'in_lucru' &&
            clients.get(s.data.clientId)?.deletedHlc === null,
        )
        .sort(
          (a, b) => b.data.date.localeCompare(a.data.date) || b.data.protocolNo - a.data.protocolNo,
        ),
    [sessions, clients],
  );
  const who = (id: string) => {
    const c = clients.get(id)?.data;
    return (!hidden && c?.displayName?.trim()) || c?.code;
  };
  const linkedSession = (o: ExpandedOccurrence) => {
    const linked = o.sessionId && selectSession({ records }, o.sessionId);
    return linked && linked.deletedHlc === null && linked.data.clientId === o.clientId
      ? linked.id
      : null;
  };
  const current = day.find(
    (o) =>
      o.clientId === next?.id &&
      o.startTime === next.start &&
      (!next.end || o.endTime === next.end) &&
      ['programata', 'confirmata'].includes(o.status),
  );
  const link = (to: string) => {
    close();
    void navigate(to);
  };
  async function begin(o: ExpandedOccurrence) {
    if (pending.current || !vault.isUnlocked()) return;
    const epoch = vault.epoch;
    const isActive = () => mounted.current && epoch === vault.epoch && vault.isUnlocked();
    const known = new Set<string>();
    const canBegin = () => isActive() && appointmentStillMatches(o, known);
    pending.current = true;
    setBusy(true);
    try {
      const id = await markAttendanceAndOpenProtocol(o, { isActive: canBegin });
      if (canBegin()) link('/protocoale/' + id);
    } catch {
      if (isActive())
        toast(canBegin() ? t.command.createError : t.calendar.toasts.changed, { tone: 'danger' });
    } finally {
      pending.current = false;
      if (isActive()) setBusy(false);
    }
  }
  return (
    <Sheet
      isOpen
      title="Astăzi în cabinet"
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
      isDismissable={!busy}
    >
      <div
        className="day-desk"
        aria-busy={busy}
        onClickCapture={(event) => {
          if (busy && event.target instanceof Element && event.target.closest('a')) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <div className="day-cover">
          <span>{weekday.format(new Date(today + 'T12:00Z'))}</span>
          {show[0] && current ? (
            <>
              <h3>
                {current.startTime} · {who(current.clientId)}
              </h3>
              <div>
                <button type="button" disabled={busy} onClick={() => void begin(current)}>
                  Începe ședința <Icon name="chevronRight" />
                </button>
                <Link onClick={close} to={'/biblioteca/' + current.clientId}>
                  Vezi dosarul
                </Link>
              </div>
              <small>La începere, programarea se marchează ca efectuată.</small>
            </>
          ) : (
            <h3>
              {day.length === 0
                ? 'Agenda e liberă'
                : day.length === 1
                  ? 'O programare'
                  : fmtCount(day.length, 'programare', 'programări')}
            </h3>
          )}
        </div>
        <div className="day-heading">
          <strong>Agenda zilei</strong>
          <Link to="/calendar" onClick={close}>
            Calendar <Icon name="chevronRight" />
          </Link>
        </div>
        {(!show[0] || !current) &&
          day.some((o) => o.status === 'programata' || o.status === 'confirmata') && (
            <small className="muted">La începere, programarea se marchează ca efectuată.</small>
          )}
        {busy && <p role="status">Se deschide protocolul…</p>}
        {day.length === 0 && (
          <Link
            className="day-add"
            to="/calendar"
            state={{ date: today, openNew: true }}
            onClick={close}
          >
            <Icon name="plus" className="dc-icon-sm" /> Adaugă o programare
          </Link>
        )}
        <ol className="day-track">
          {day.map((o) => {
            const protocol = linkedSession(o);
            const action = o.status === 'efectuata' ? 'Protocol nou' : 'Începe';
            const label = who(o.clientId) + ' · ' + o.startTime;
            return (
              <li
                key={o.appointmentId + o.originalDate}
                data-current={o === current}
                data-status={o.status}
              >
                <time dateTime={today + 'T' + o.startTime}>{o.startTime}</time>
                <Link to={'/biblioteca/' + o.clientId} onClick={close}>
                  <strong>{who(o.clientId)}</strong>
                  {o.isRecurring && (
                    <span className="day-recurring" title={t.calendar.recurringBadge}>
                      <Icon name="repeat" className="dc-icon-sm" />
                      <span className="sr-only">{t.calendar.recurringBadge}</span>
                    </span>
                  )}
                  <small>
                    {t.calendar.status[o.status]} · până la {o.endTime}
                    {o.endDate !== today && ' (+1 zi)'}
                  </small>
                </Link>
                {protocol ? (
                  <Link
                    className="day-protocol"
                    aria-label={'Protocol · ' + label}
                    to={'/protocoale/' + protocol}
                    onClick={close}
                  >
                    Protocol
                  </Link>
                ) : (
                  o.status !== 'anulata' &&
                  o.status !== 'neprezentare' && (
                    <Button
                      size="sm"
                      aria-label={action + ' · ' + label}
                      isDisabled={busy}
                      onPress={() => void begin(o)}
                    >
                      {action}
                    </Button>
                  )
                )}
              </li>
            );
          })}
        </ol>
        {show[1] && drafts.length > 0 && (
          <details className="day-drafts">
            <summary>Protocoale în lucru ({drafts.length})</summary>
            {drafts.slice(0, draftLimit).map((s) => (
              <Link className="day-heading" onClick={close} key={s.id} to={'/protocoale/' + s.id}>
                <strong>
                  {who(s.data.clientId)} · Ședința {s.data.sessionNo}
                </strong>
                <small>{fmtDate(s.data.date)}</small>
              </Link>
            ))}
            {drafts.length > draftLimit && (
              <Button size="sm" onPress={() => setDraftLimit((n) => n + 20)}>
                Arată mai multe
              </Button>
            )}
          </details>
        )}
        {show[2] && (
          <Link className="day-heading" onClick={close} to="/rapoarte/financiar">
            <span>De încasat luna aceasta</span>
            <strong>{hidden ? '•••' : unpaid.toLocaleString('ro-RO') + ' lei'}</strong>
          </Link>
        )}
        <details>
          <summary>Personalizează panoul</summary>
          {widgets.map((name, i) => (
            <label key={name}>
              <input
                type="checkbox"
                checked={show[i]}
                onChange={() => {
                  const visible = show.map((v, k) => (i === k ? !v : v));
                  setShow(visible);
                  try {
                    localStorage.setItem(key, visible.map(Number).join(''));
                  } catch {
                    /* in-memory */
                  }
                }}
              />
              {name}
            </label>
          ))}
        </details>
      </div>
    </Sheet>
  );
}
