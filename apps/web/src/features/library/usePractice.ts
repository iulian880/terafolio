import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_APPOINTMENT_TZ } from '@terafolio/shared';
import {
  selectAllSessions,
  selectAppointments,
  selectClients,
  useEntities,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { practiceIndex } from './library-utils';

const time = new Intl.DateTimeFormat('ro-RO', {
  timeZone: DEFAULT_APPOINTMENT_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Dossiers, sessions and the day's program, refreshed every minute while the page is open. */
export function usePractice() {
  const records = useEntities((s) => s.records);
  const hidden = useNamesHidden();
  const clients = useMemo(
    () => selectClients({ records }).map((c) => visibleClient(c, hidden)),
    [records, hidden],
  );
  const sessions = useMemo(() => selectAllSessions({ records }), [records]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = window.setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  const today = todayIsoDate(now);
  const at = time.format(now);
  const index = useMemo(
    () => practiceIndex(selectAppointments({ records }), sessions, today, at),
    [records, sessions, today, at],
  );
  return { records, hidden, clients, sessions, today, at, index };
}
