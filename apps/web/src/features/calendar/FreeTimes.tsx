import { useEffect, useMemo, useRef, useState } from 'react';
import { addDaysIso, IsoDateSchema } from '@dc/shared';
import {
  selectAppointments,
  selectProfile,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { Button, Icon, Sheet, TextField } from '../../ui';
import { fmtCount, t } from '../../text/ro';
import { AppointmentClient } from './AppointmentCard';
import { calendarNow, checkAvailability, DEFAULT_CALENDAR } from './availability';
import { formatRomanianDayHeading, isoWeekdayIndex } from './calendar-utils';
import { CopyAction } from './CopyAction';
import { MAX_PROPOSALS, proposalLink } from './proposal';
import { readBusyCalendar, withoutExternalConflicts } from './external-calendar';
import { useBridge } from './bridge/service';

export type Slot = { date: string; startTime?: string; durationMin?: number; clientId?: string };
const currentTime = () => ({ ...calendarNow(), timestamp: Date.now() });

export function FreeTimes({
  start,
  clients,
  clientId,
  close,
  pick,
}: {
  start: string;
  clients: ReadonlyMap<string, ClientRecord>;
  clientId?: string;
  close: () => void;
  pick: (slot: Slot) => void;
}) {
  const records = useEntities((state) => state.records);
  const profile = selectProfile({ records });
  const calendar = profile.calendar ?? DEFAULT_CALENDAR;
  const [now, setNow] = useState(currentTime);
  const [from, setFrom] = useState(start < now.day ? now.day : start);
  const [duration, setDuration] = useState(String(profile.defaultDurationMin));
  const [proposing, setProposing] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const [external, setExternal] = useState<ReturnType<typeof readBusyCalendar>>();
  const bridge = useBridge();
  const google = bridge.google.result;
  const apple = bridge.apple.result;
  const unchecked = Object.values(bridge).some(
    (entry) =>
      entry.connected &&
      (entry.error ||
        !entry.result ||
        !entry.syncedAt ||
        now.timestamp - entry.syncedAt > 300000 ||
        from > addDaysIso(now.day, 54)),
  );
  const [fileError, setFileError] = useState(false);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function importBusy(file: File) {
    setLoading(true);
    setFileError(false);
    setExternal(undefined);
    setChoices([]);
    try {
      if (file.size > 2_000_000) throw Error('file');
      setExternal(readBusyCalendar(await file.text()));
    } catch {
      setFileError(true);
    } finally {
      setLoading(false);
    }
  }
  const durationMin = Number(duration);
  const validDuration = /^\d+$/.test(duration) && durationMin >= 10 && durationMin <= 240;
  const validDate = IsoDateSchema.safeParse(from).success && from >= now.day && from < '9999-12-10';
  const client = clientId ? clients.get(clientId) : undefined;
  const stale = Boolean(clientId && (!client?.data.waiting || client.data.status === 'incheiat'));
  useEffect(() => {
    const update = () => setNow(currentTime());
    const timer = window.setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const days = useMemo(() => {
    if (!validDate || !validDuration) return [];
    const bookings = selectAppointments({ records }).filter((a) => clients.has(a.data.clientId));
    // Both the original time and a proposed move are reserved until reviewed.
    const busy = [...(external?.intervals ?? [])];
    for (const result of [google, apple]) {
      if (!result) continue;
      busy.push(...result.busy);
      for (const item of result.suggestions) if (item.remote) busy.push(item.remote);
    }
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDaysIso(from, i);
      const hours = calendar.days[isoWeekdayIndex(date)];
      const earliest = date === now.day ? now.minute + 1 : 0;
      const result =
        hours &&
        checkAvailability(
          {
            date,
            startTime: hours.start,
            durationMin,
            status: 'programata',
            series: null,
          },
          bookings,
          undefined,
          earliest,
          calendar,
        );
      const slots = withoutExternalConflicts(
        result?.slots ?? [],
        date,
        durationMin,
        calendar.bufferMin,
        busy,
      );
      return { date, hours, slots };
    });
  }, [
    validDate,
    validDuration,
    records,
    clients,
    calendar,
    from,
    durationMin,
    now,
    external,
    google,
    apple,
  ]);
  const active = choices.filter((value) =>
    days.some((day) => day.date === value.slice(0, 10) && day.slots.includes(value.slice(11))),
  );
  const link = proposing && !unchecked ? proposalLink(active, durationMin) : '';
  const [selected, setSelected] = useState<string>();
  const current =
    days.find((day) => day.date === selected && day.slots.length) ??
    days.find((day) => day.slots.length);
  return (
    <Sheet
      isOpen
      title="Ore libere"
      onOpenChange={close}
      footer={
        proposing ? (
          <>
            <Button
              onPress={() => {
                setProposing(false);
                setChoices([]);
              }}
            >
              Înapoi
            </Button>
            <CopyAction label={'Copiază linkul (' + active.length + ')'} text={link} />
          </>
        ) : (
          <Button
            isDisabled={stale || loading || !validDate || !validDuration}
            onPress={() => pick({ date: current?.date ?? from, clientId, durationMin })}
          >
            Alege ora manual
          </Button>
        )
      }
    >
      <div className="dc-schedule">
        {client && <AppointmentClient client={client} />}
        {unchecked && (
          <p role="alert">
            Unele ore nu au putut fi verificate. Sincronizează calendarele și alege o săptămână din
            următoarele 60 de zile înainte de a trimite propunerea.
          </p>
        )}
        {stale && <p role="alert">Lista de așteptare s-a schimbat. Redeschide lista.</p>}
        <div className="dc-planner-fields">
          <TextField
            type="date"
            label="Începând cu"
            value={from}
            onChange={(value) => {
              setFrom(value);
              setChoices([]);
            }}
            errorMessage={validDate ? undefined : 'Alege ziua de azi sau o dată viitoare.'}
          />
          <TextField
            type="number"
            label="Durata (min)"
            inputMode="numeric"
            value={duration}
            onChange={(value) => {
              setDuration(value);
              setChoices([]);
            }}
            errorMessage={validDuration ? undefined : 'Între 10 și 240 de minute.'}
          />
        </div>
        <div className="dc-free-options">
          <Button
            size="sm"
            onPress={() => {
              setProposing(!proposing);
              setChoices([]);
            }}
            aria-pressed={proposing}
          >
            <Icon name="share" className="dc-icon-sm" /> Creează link
          </Button>
          <input
            hidden
            ref={input}
            type="file"
            accept=".ics,text/calendar"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void importBusy(file);
            }}
          />
          <Button
            size="sm"
            isDisabled={loading}
            onPress={() => (external ? setExternal(undefined) : input.current?.click())}
          >
            <Icon name={external ? 'x' : 'upload'} className="dc-icon-sm" />{' '}
            {external ? 'Elimină .ics' : 'Verifică .ics'}
          </Button>
        </div>
        {external && (
          <p role="status">
            {fmtCount(external.intervals.length, 'interval ocupat', 'intervale ocupate')} din
            fișier. Se aplică doar aici, până închizi fereastra.
            {external.skipped > 0 && (
              <strong> Evenimente recurente sau incompatibile omise · {external.skipped}</strong>
            )}
          </p>
        )}
        {fileError && <p role="alert">Alege un calendar .ics valid de cel mult 2 MB.</p>}
        {proposing && (
          <p className="dc-invite-help">
            Alege cel mult 6 intervale. Linkul include doar datele, orele și durata. Nu rezervă
            locuri. Confirmă apoi programarea în calendar.
          </p>
        )}
        {proposing && active.length > 0 && !link && !unchecked && (
          <p role="alert">
            Un interval a trecut sau coincide cu schimbarea orei. Alege alt interval.
          </p>
        )}
        {days.length > 0 && (
          <div>
            <div className="dc-free-days" role="group" aria-label="Următoarele 7 zile">
              {days.map(({ date, hours, slots }) => {
                const label = formatRomanianDayHeading(date, now.day);
                const count = active.filter((value) => value.startsWith(date)).length;
                const availability = slots.length
                  ? 'De la ' + slots[0]
                  : hours
                    ? 'Fără locuri'
                    : 'Zi liberă';
                const name =
                  label +
                  ' · ' +
                  availability +
                  (count ? ' · ' + fmtCount(count, 'oră aleasă', 'ore alese') : '');
                return (
                  <button
                    key={date}
                    type="button"
                    className="dc-free-day-label"
                    title={name}
                    aria-label={name}
                    disabled={!slots.length}
                    aria-pressed={current?.date === date}
                    data-chosen={count || undefined}
                    onClick={() => setSelected(date)}
                  >
                    <span>{t.calendar.weekdaysShort[isoWeekdayIndex(date)]}</span>
                    <strong>{Number(date.slice(8))}</strong>
                  </button>
                );
              })}
            </div>
            {current ? (
              <>
                <p className="dc-free-heading" aria-live="polite">
                  <strong>{formatRomanianDayHeading(current.date, now.day)}</strong>
                  {calendar.bufferMin > 0 && (
                    <span className="muted">Pauză de {calendar.bufferMin} min</span>
                  )}
                </p>
                <div
                  className="dc-free-slots"
                  role="group"
                  aria-label={formatRomanianDayHeading(current.date, now.day)}
                >
                  {current.slots.map((startTime) => {
                    const value = current.date + 'T' + startTime;
                    const chosen = active.includes(value);
                    return (
                      <button
                        type="button"
                        key={value}
                        aria-pressed={proposing ? chosen : undefined}
                        disabled={
                          stale ||
                          loading ||
                          (proposing && !chosen && active.length >= MAX_PROPOSALS)
                        }
                        onClick={() => {
                          if (proposing)
                            setChoices(
                              chosen ? active.filter((v) => v !== value) : [...active, value],
                            );
                          else pick({ date: current.date, startTime, durationMin, clientId });
                        }}
                      >
                        {startTime}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="dc-free-heading" role="status">
                Nu există intervale libere în aceste 7 zile.
              </p>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
