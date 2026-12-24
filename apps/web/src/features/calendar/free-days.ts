import { useEffect, useMemo, useState } from 'react';
import { addDaysIso, IsoDateSchema } from '@terafolio/shared';
import {
  selectAppointments,
  selectClient,
  selectProfile,
  useEntities,
  type EntitiesState,
} from '../../local/entities';
import { calendarNow, checkAvailability, DEFAULT_CALENDAR } from './availability';
import { useBridge } from './bridge/service';
import { SYNC_DAYS } from './bridge/timing';
import { isoWeekdayIndex } from './calendar-utils';
import { withoutExternalConflicts } from './external-calendar';

type Busy = Parameters<typeof withoutExternalConflicts>[4];
type Bridge = ReturnType<typeof useBridge.getState>;
export interface FreeDay {
  date: string;
  /** Null on a day off. */
  hours: { start: string; end: string } | null;
  slots: string[];
}

/** Everything the connected calendars keep busy, on top of the appointments in the app. */
export function busyElsewhere(bridge: Bridge = useBridge.getState()): Busy {
  // Both the original time and a proposed move are reserved until reviewed.
  return [bridge.google.result, bridge.apple.result].flatMap((result) =>
    result
      ? [...result.busy, ...result.suggestions.flatMap(({ remote }) => (remote ? [remote] : []))]
      : [],
  );
}

/** Free times inside the working hours of one day, with the breaks chosen in settings. */
export function freeDay(
  state: Pick<EntitiesState, 'records'>,
  date: string,
  durationMin: number,
  busy: Busy,
  now = calendarNow(),
): FreeDay {
  const calendar = selectProfile(state).calendar ?? DEFAULT_CALENDAR;
  const hours = calendar.days[isoWeekdayIndex(date)] ?? null;
  if (!hours || date < now.day) return { date, hours, slots: [] };
  const result = checkAvailability(
    { date, startTime: hours.start, durationMin, status: 'programata', series: null },
    selectAppointments(state).filter(
      ({ data }) => selectClient(state, data.clientId)?.deletedHlc === null,
    ),
    undefined,
    date === now.day ? now.minute + 1 : 0,
    calendar,
  );
  const slots = result?.slots ?? [];
  return {
    date,
    hours,
    slots: withoutExternalConflicts(slots, date, durationMin, calendar.bufferMin, busy),
  };
}

/** Is there a connected calendar that was not read recently, or not as far as this day? */
export function calendarUnchecked(
  date: string,
  bridge: Bridge = useBridge.getState(),
  now = currentTime(),
) {
  return Object.values(bridge).some(
    (entry) =>
      entry.connected &&
      (entry.error ||
        !entry.result ||
        !entry.syncedAt ||
        now.timestamp - entry.syncedAt > 300000 ||
        date > addDaysIso(now.day, SYNC_DAYS)),
  );
}

const currentTime = () => ({ ...calendarNow(), timestamp: Date.now() });
const NOTHING: Busy = [];

/** Seven days that start with the chosen one, always up to date. */
export function useFreeDays(start: string, duration: string, extra: Busy = NOTHING) {
  const records = useEntities((state) => state.records);
  const bridge = useBridge();
  const [now, setNow] = useState(currentTime);
  useEffect(() => {
    const update = () => setNow(currentTime());
    const timer = window.setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const durationMin = Number(duration);
  const validDuration = /^\d+$/.test(duration) && durationMin >= 10 && durationMin <= 240;
  const validDate =
    IsoDateSchema.safeParse(start).success && start >= now.day && start < '9999-12-10';
  const days = useMemo(() => {
    if (!validDate || !validDuration) return [];
    const busy = [...extra, ...busyElsewhere(bridge)];
    return Array.from({ length: 7 }, (_, i) =>
      freeDay({ records }, addDaysIso(start, i), durationMin, busy, now),
    );
  }, [validDate, validDuration, records, start, durationMin, now, extra, bridge]);
  // The whole week has to be covered, not only its first day.
  const unchecked = calendarUnchecked(validDate ? addDaysIso(start, 6) : start, bridge, now);
  return { days, today: now.day, unchecked, validDate, validDuration };
}
