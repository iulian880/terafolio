import { useRef, useState } from 'react';
import { selectProfile, useEntities, type ClientRecord } from '../../local/entities';
import { Button, Icon, Sheet, TextField } from '../../ui';
import { fmtCount } from '../../text/ro';
import { AppointmentClient } from './AppointmentCard';
import { calendarNow } from './availability';
import { CopyAction } from './CopyAction';
import { readBusyCalendar } from './external-calendar';
import { useFreeDays } from './free-days';
import { MAX_PROPOSALS, proposalLink } from './proposal';
import { SlotPicker, useOpenDay } from './SlotPicker';

export type Slot = { date: string; startTime?: string; durationMin?: number; clientId?: string };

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
  const [from, setFrom] = useState(() => {
    const { day } = calendarNow();
    return start < day ? day : start;
  });
  const [duration, setDuration] = useState(String(profile.defaultDurationMin));
  const [proposing, setProposing] = useState(false);
  const [choices, setChoices] = useState<string[]>([]);
  const [external, setExternal] = useState<ReturnType<typeof readBusyCalendar>>();
  const { days, today, unchecked, validDate, validDuration } = useFreeDays(
    from,
    duration,
    external?.intervals,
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
  const client = clientId ? clients.get(clientId) : undefined;
  const stale = Boolean(clientId && (!client?.data.waiting || client.data.status === 'incheiat'));
  const active = choices.filter((value) =>
    days.some((day) => day.date === value.slice(0, 10) && day.slots.includes(value.slice(11))),
  );
  const link = proposing && !unchecked ? proposalLink(active, durationMin) : '';
  const open = useOpenDay(days);
  const { current } = open;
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
      <div className="tf-schedule">
        {client && <AppointmentClient client={client} />}
        {unchecked && (
          <p role="alert">
            Unele ore nu au putut fi verificate. Sincronizează calendarele și alege o săptămână din
            următoarele 60 de zile înainte de a trimite propunerea.
          </p>
        )}
        {stale && <p role="alert">Lista de așteptare s-a schimbat. Redeschide lista.</p>}
        <div className="tf-planner-fields">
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
        <div className="tf-free-options">
          <Button
            size="sm"
            onPress={() => {
              setProposing(!proposing);
              setChoices([]);
            }}
            aria-pressed={proposing}
          >
            <Icon name="share" className="tf-icon-sm" /> Creează link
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
            <Icon name={external ? 'x' : 'upload'} className="tf-icon-sm" />{' '}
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
          <p className="tf-invite-help">
            Alege cel mult 6 intervale. Linkul include doar datele, orele și durata. Nu rezervă
            locuri. Confirmă apoi programarea în calendar.
          </p>
        )}
        {proposing && active.length > 0 && !link && !unchecked && (
          <p role="alert">
            Un interval a trecut sau coincide cu schimbarea orei. Alege alt interval.
          </p>
        )}
        <SlotPicker
          days={days}
          today={today}
          open={open}
          pause={profile.calendar?.bufferMin ?? 0}
          chosen={proposing ? active : undefined}
          isDisabled={(chosen) =>
            stale || loading || (proposing && !chosen && active.length >= MAX_PROPOSALS)
          }
          onPick={(date, startTime) => {
            const value = date + 'T' + startTime;
            if (proposing)
              setChoices(
                active.includes(value) ? active.filter((v) => v !== value) : [...active, value],
              );
            else pick({ date, startTime, durationMin, clientId });
          }}
        />
      </div>
    </Sheet>
  );
}
