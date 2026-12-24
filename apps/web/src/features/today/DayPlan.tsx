import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  addDaysIso,
  expandAppointmentOccurrences,
  type ExpandedOccurrence,
} from '@terafolio/shared';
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
import { Button, Icon, toast } from '../../ui';
import { t, fmtDate, fmtCount } from '../../text/ro';
import { CollectPayment, money, unpaidSessions } from '../financial/CollectPayment';
import { PatientReplies } from '../portal/PatientReplies';
import { BackupBanner } from '../settings/BackupBanner';
import { dayPart, DayScene } from './DayScene';
import { Reminders } from './Reminders';

const weekday = new Intl.DateTimeFormat('ro-RO', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const onDay = new Intl.DateTimeFormat('ro-RO', { weekday: 'long', timeZone: 'UTC' });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
type Props = {
  today: string;
  /** Local time, HH:MM. */
  at: string;
  clients: Map<string, ClientRecord>;
  sessions: SessionRecord[];
  next: { id: string; start: string; end?: string } | undefined;
  hidden: boolean;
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

function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}
export function nextCaption(start: string, end: string, at: string) {
  const wait = minutes(start) - minutes(at);
  if (wait <= 0) return 'În program până la ' + end;
  return wait <= 60 ? 'Peste ' + fmtCount(wait, 'minut', 'minute') : 'Următoarea ședință';
}

export function DayPlan({ today, at, clients, sessions, next, hidden }: Props) {
  const [draftLimit, setDraftLimit] = useState(3);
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
  /** When today holds nothing more, the week ahead is what remains to be known. */
  const ahead = useMemo(() => {
    if (current) return undefined;
    return collectOccurrencesInRange(
      selectAppointments({ records }),
      clients,
      addDaysIso(today, 1),
      addDaysIso(today, 7),
    ).find((o) => ['programata', 'confirmata'].includes(o.status));
  }, [clients, current, records, today]);
  const last = useMemo(() => {
    if (!current) return undefined;
    return sessions
      .filter(
        (s) =>
          s.deletedHlc === null &&
          s.data.clientId === current.clientId &&
          s.data.status === 'finalizata' &&
          s.data.date <= today,
      )
      .sort(
        (a, b) => b.data.date.localeCompare(a.data.date) || b.data.sessionNo - a.data.sessionNo,
      )[0];
  }, [current, sessions, today]);
  /** With nothing booked, the dossiers worked on lately are the likeliest next step. */
  const recent = useMemo(() => {
    if (day.length) return [];
    const touched = new Map([...clients.values()].map((c) => [c.id, c.createdAt]));
    for (const s of sessions) {
      const at = touched.get(s.data.clientId);
      if (at !== undefined && s.deletedHlc === null)
        touched.set(s.data.clientId, Math.max(at, s.createdAt));
    }
    return [...clients.values()]
      .filter((c) => c.data.status !== 'incheiat')
      .sort((a, b) => (touched.get(b.id) ?? 0) - (touched.get(a.id) ?? 0))
      .slice(0, 5);
  }, [clients, day.length, sessions]);
  const owed = useMemo(
    () => unpaidSessions(sessions, today).filter((s) => clients.has(s.data.clientId)),
    [clients, sessions, today],
  );
  const owedTotal = owed.reduce((sum, s) => sum + s.data.paymentAmount, 0);
  const recall = last?.data.q5.trim() || last?.data.q3.trim();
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
      if (canBegin()) void navigate('/protocoale/' + id);
    } catch {
      if (isActive())
        toast(canBegin() ? t.command.createError : t.calendar.toasts.changed, { tone: 'danger' });
    } finally {
      pending.current = false;
      if (isActive()) setBusy(false);
    }
  }
  return (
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
      <DayScene part={dayPart(at)}>
        <h1>
          <time dateTime={today}>{weekday.format(new Date(today + 'T12:00Z'))}</time>
        </h1>
        {current ? (
          <div>
            <p>{nextCaption(current.startTime, current.endTime, at)}</p>
            <h2>
              {current.startTime} · {who(current.clientId)}
            </h2>
            <div className="day-scene-actions">
              <button
                className="day-start"
                type="button"
                disabled={busy}
                onClick={() => void begin(current)}
              >
                Începe ședința <Icon name="chevronRight" />
              </button>
              <Link to={'/biblioteca/' + current.clientId}>Vezi dosarul</Link>
            </div>
          </div>
        ) : (
          <div>
            <h2>{day.length === 0 ? 'Agenda e liberă' : 'Nicio ședință rămasă azi'}</h2>
            {(day.length === 0 || ahead) && (
              <div className="day-scene-actions">
                {day.length === 0 && (
                  <Link className="day-start" to="/calendar" state={{ date: today, openNew: true }}>
                    <Icon name="plus" /> Adaugă o programare
                  </Link>
                )}
                {ahead && (
                  <Link to="/calendar" state={{ date: ahead.effectiveDate }}>
                    {ahead.effectiveDate === addDaysIso(today, 1)
                      ? 'Mâine'
                      : capital(onDay.format(new Date(ahead.effectiveDate + 'T12:00Z')))}
                    {', ' + ahead.startTime + ' · ' + who(ahead.clientId)}
                  </Link>
                )}
              </div>
            )}
          </div>
        )}
      </DayScene>
      {busy && <p role="status">Se deschide protocolul…</p>}
      <PatientReplies who={who} />

      {day.length > 0 && (
        <section className="day-agenda" aria-labelledby="day-agenda-title">
          <div className="day-heading">
            <h2 id="day-agenda-title">Agenda zilei</h2>
            <Link to="/calendar">
              Tot calendarul <Icon name="chevronRight" />
            </Link>
          </div>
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
                  <Link to={'/biblioteca/' + o.clientId}>
                    <strong>{who(o.clientId)}</strong>
                    {o.isRecurring && (
                      <span className="day-recurring" title={t.calendar.recurringBadge}>
                        <Icon name="repeat" className="tf-icon-sm" />
                        <span className="sr-only">{t.calendar.recurringBadge}</span>
                      </span>
                    )}
                    <small>
                      {o.status !== 'programata' && t.calendar.status[o.status] + ' · '}
                      până la {o.endTime}
                      {o.endDate !== today && ' (+1 zi)'}
                    </small>
                  </Link>
                  {protocol ? (
                    <Link
                      className="day-protocol"
                      aria-label={'Protocol · ' + label}
                      to={'/protocoale/' + protocol}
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
          {day.some((o) => o.status === 'programata' || o.status === 'confirmata') && (
            <small className="muted">La începere, programarea se marchează ca efectuată.</small>
          )}
        </section>
      )}

      {recent.length > 0 && (
        <section className="day-agenda" aria-labelledby="day-recent-title">
          <div className="day-heading">
            <h2 id="day-recent-title">Dosare recente</h2>
            <Link to="/biblioteca">
              Toate dosarele <Icon name="chevronRight" />
            </Link>
          </div>
          <div className="day-recent">
            {recent.map((c) => (
              <Link className="day-row" key={c.id} to={'/biblioteca/' + c.id}>
                <strong>{who(c.id)}</strong>
                <Icon name="chevronRight" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="day-side">
        {!hidden && last && recall && (
          <details className="day-recall">
            <summary>
              <Icon name="bookmark" /> De la ultima ședință
              <Icon name="chevronRight" />
            </summary>
            <p>{recall}</p>
            <Link to={'/protocoale/' + last.id}>Protocolul din {fmtDate(last.data.date)}</Link>
          </details>
        )}
        <Reminders today={today} clients={clients} who={who} />
        {drafts.length > 0 && (
          <section className="day-drafts" aria-labelledby="day-drafts-title">
            <h2 id="day-drafts-title">Protocoale de finalizat ({drafts.length})</h2>
            {drafts.slice(0, draftLimit).map((s) => (
              <Link className="day-row" key={s.id} to={'/protocoale/' + s.id}>
                <strong>
                  {who(s.data.clientId)} · Ședința {s.data.sessionNo}
                </strong>
                <small>{fmtDate(s.data.date)}</small>
                <Icon name="chevronRight" />
              </Link>
            ))}
            {drafts.length > draftLimit && (
              <Button size="sm" onPress={() => setDraftLimit((n) => n + 20)}>
                Arată mai multe
              </Button>
            )}
          </section>
        )}
        {owed.length > 0 && (
          <section className="day-owed" aria-labelledby="day-owed-title">
            <div className="day-heading">
              <h2 id="day-owed-title">{t.financial.collect.title}</h2>
              <strong>{hidden ? '•••' : money(owedTotal)}</strong>
            </div>
            {owed.slice(0, 3).map((s) => (
              <div className="day-row" key={s.id}>
                <Link to={'/biblioteca/' + s.data.clientId}>
                  <strong>{who(s.data.clientId)}</strong>
                  <small>
                    {fmtDate(s.data.date)}
                    {!hidden && ' · ' + money(s.data.paymentAmount)}
                  </small>
                </Link>
                <CollectPayment
                  session={s}
                  label={who(s.data.clientId) + ' · ' + fmtDate(s.data.date)}
                />
              </div>
            ))}
            {owed.length > 3 && (
              <Link className="day-row" to="/rapoarte/financiar">
                <span>{t.financial.collect.rest(owed.length - 3)}</span>
                <Icon name="chevronRight" />
              </Link>
            )}
          </section>
        )}
        <BackupBanner />
      </div>
    </div>
  );
}
