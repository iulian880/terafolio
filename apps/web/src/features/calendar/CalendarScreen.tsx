import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  addDaysIso,
  expandAppointmentOccurrences,
  IsoDateSchema,
  monthGridIso,
  weekBoundsIso,
  type ExpandedOccurrence,
} from '@dc/shared';
import { markAttendanceAndOpenProtocol } from '../../local/appointments';
import {
  selectAppointment,
  selectAppointments,
  selectClients,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { Button, Icon, toast } from '../../ui';
import { AgendaView } from './AgendaView';
import { AppointmentSheet } from './AppointmentSheet';
import {
  collectOccurrencesInRange,
  formatRomanianMonthYear,
  formatWeekRange,
  parseIsoDateParts,
  readCalendarViewMode,
  shiftMonthIso,
  writeCalendarViewMode,
  type CalendarViewMode,
} from './calendar-utils';
import { IcsExportDialog } from './IcsExportDialog';
import { MonthView } from './MonthView';
import { WeekView } from './WeekView';
import './calendar.css';

const VIEW_MODES: readonly { mode: CalendarViewMode; label: string }[] = [
  { mode: 'agenda', label: t.calendar.views.agenda },
  { mode: 'saptamana', label: t.calendar.views.week },
  { mode: 'luna', label: t.calendar.views.month },
];

function validIsoOrNull(raw: string | null): string | null {
  if (!raw) return null;
  return IsoDateSchema.safeParse(raw).success ? raw : null;
}

export function CalendarScreen() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const todayIso = todayIsoDate();

  const dataParam = validIsoOrNull(searchParams.get('data'));
  const nouParam = searchParams.get('nou');
  const programareParam = searchParams.get('programare');

  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => readCalendarViewMode());
  const [anchorDate, setAnchorDate] = useState<string>(() => dataParam ?? todayIso);
  const [selectedDate, setSelectedDate] = useState<string>(() => dataParam ?? todayIso);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingOccurrence, setEditingOccurrence] = useState<ExpandedOccurrence | null>(null);
  const [newDefaultDate, setNewDefaultDate] = useState<string | undefined>(undefined);
  const [icsOpen, setIcsOpen] = useState(false);

  const protocolBusyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const records = useEntities((s) => s.records);

  const clientsById = useMemo(() => {
    const map = new Map<string, ClientRecord>();
    for (const client of selectClients({ records })) {
      if (client.deletedHlc === null) {
        map.set(client.id, client);
      }
    }
    return map;
  }, [records]);

  const appointments = useMemo(() => selectAppointments({ records }), [records]);

  // Sync ?data=YYYY-MM-DD when URL changes externally
  const [lastSyncedDataParam, setLastSyncedDataParam] = useState<string | null>(dataParam);
  if (dataParam !== lastSyncedDataParam) {
    setLastSyncedDataParam(dataParam);
    if (dataParam) {
      setAnchorDate(dataParam);
      setSelectedDate(dataParam);
    }
  }

  // Handle one-shot query params ?nou=1 and ?programare=ID
  const actionKey =
    nouParam === '1'
      ? `nou:${dataParam ?? ''}`
      : programareParam
        ? `programare:${programareParam}:${dataParam ?? ''}`
        : null;
  const [handledActionKey, setHandledActionKey] = useState<string | null>(null);

  if (actionKey !== handledActionKey) {
    setHandledActionKey(actionKey);
    if (nouParam === '1') {
      setEditingOccurrence(null);
      setNewDefaultDate(dataParam ?? selectedDate);
      setSheetOpen(true);
    } else if (programareParam) {
      const appt = selectAppointment({ records }, programareParam);
      if (appt) {
        let occ: ExpandedOccurrence | undefined;
        if (dataParam) {
          occ = expandAppointmentOccurrences(appt.id, appt.data, dataParam, dataParam)[0];
        }
        if (!occ) {
          occ = expandAppointmentOccurrences(
            appt.id,
            appt.data,
            appt.data.date,
            addDaysIso(appt.data.date, 365),
          )[0];
        }
        if (occ) {
          setAnchorDate(occ.effectiveDate);
          setSelectedDate(occ.effectiveDate);
          setEditingOccurrence(occ);
          setNewDefaultDate(undefined);
          setSheetOpen(true);
        }
      }
    }
  }

  useEffect(() => {
    if (nouParam !== '1' && !programareParam) return;
    const next = new URLSearchParams(searchParams);
    next.delete('nou');
    next.delete('programare');
    setSearchParams(next, { replace: true });
  }, [nouParam, programareParam, searchParams, setSearchParams]);

  const handleViewModeChange = (nextMode: CalendarViewMode) => {
    setViewMode(nextMode);
    writeCalendarViewMode(nextMode);
  };

  const [anchorYear, anchorMonth] = parseIsoDateParts(anchorDate);

  const { rangeStart, rangeEnd, periodLabel } = useMemo(() => {
    if (viewMode === 'saptamana') {
      const { start, end } = weekBoundsIso(anchorDate);
      return {
        rangeStart: start,
        rangeEnd: end,
        periodLabel: formatWeekRange(start, end),
      };
    }
    if (viewMode === 'luna') {
      const grid = monthGridIso(anchorYear, anchorMonth);
      const start = grid[0] ?? anchorDate;
      const end = grid[grid.length - 1] ?? anchorDate;
      return {
        rangeStart: start,
        rangeEnd: end,
        periodLabel: formatRomanianMonthYear(anchorYear, anchorMonth),
      };
    }
    const start = anchorDate;
    const end = addDaysIso(anchorDate, 30);
    return {
      rangeStart: start,
      rangeEnd: end,
      periodLabel: formatWeekRange(start, end),
    };
  }, [viewMode, anchorDate, anchorYear, anchorMonth]);

  const occurrences = useMemo(
    () => collectOccurrencesInRange(appointments, clientsById, rangeStart, rangeEnd),
    [appointments, clientsById, rangeStart, rangeEnd],
  );

  const handlePrev = () => {
    if (viewMode === 'saptamana') {
      const next = addDaysIso(anchorDate, -7);
      setAnchorDate(next);
      setSelectedDate(next);
    } else if (viewMode === 'luna') {
      const next = shiftMonthIso(anchorDate, -1);
      setAnchorDate(next);
      setSelectedDate(next);
    } else {
      const next = addDaysIso(anchorDate, -30);
      setAnchorDate(next);
      setSelectedDate(next);
    }
  };

  const handleNext = () => {
    if (viewMode === 'saptamana') {
      const next = addDaysIso(anchorDate, 7);
      setAnchorDate(next);
      setSelectedDate(next);
    } else if (viewMode === 'luna') {
      const next = shiftMonthIso(anchorDate, 1);
      setAnchorDate(next);
      setSelectedDate(next);
    } else {
      const next = addDaysIso(anchorDate, 30);
      setAnchorDate(next);
      setSelectedDate(next);
    }
  };

  const handleToday = () => {
    setAnchorDate(todayIso);
    setSelectedDate(todayIso);
  };

  const openNewSheet = (date?: string) => {
    setEditingOccurrence(null);
    setNewDefaultDate(date ?? selectedDate);
    setSheetOpen(true);
  };

  const openEditSheet = (occ: ExpandedOccurrence) => {
    setEditingOccurrence(occ);
    setNewDefaultDate(undefined);
    setSheetOpen(true);
  };

  const handleOpenProtocol = async (occ: ExpandedOccurrence) => {
    if (protocolBusyRef.current || !vault.isUnlocked()) return;
    const startEpoch = vault.epoch;
    const isActive = () => mountedRef.current && vault.isUnlocked() && vault.epoch === startEpoch;
    protocolBusyRef.current = true;
    try {
      const sessionId = await markAttendanceAndOpenProtocol(
        {
          appointmentId: occ.appointmentId,
          clientId: occ.clientId,
          originalDate: occ.originalDate,
          effectiveDate: occ.effectiveDate,
          isRecurring: occ.isRecurring,
          sessionId: occ.sessionId,
        },
        { isActive },
      );
      protocolBusyRef.current = false;
      if (!isActive()) return;
      navigate(`/protocoale/${sessionId}`);
    } catch {
      protocolBusyRef.current = false;
      if (mountedRef.current) {
        toast(t.command.createError, { tone: 'danger' });
      }
    }
  };

  return (
    <WorkspaceShell>
      <section className="dc-calendar" aria-label={t.calendar.title}>
        <header className="dc-cal-header">
          <div className="dc-cal-heading">
            <h1>{t.calendar.title}</h1>
            <p className="dc-cal-period">{periodLabel}</p>
          </div>
          <div className="dc-cal-header-actions">
            <Button variant="secondary" onPress={() => setIcsOpen(true)}>
              <Icon name="download" className="dc-icon-sm" />
              {t.calendar.exportIcs}
            </Button>
            <Button variant="primary" onPress={() => openNewSheet()}>
              {t.calendar.newAppointment}
            </Button>
          </div>
        </header>

        <div className="dc-cal-toolbar">
          <div
            className="dc-cal-view-switch"
            role="group"
            aria-label={t.calendar.viewsLabel}
          >
            {VIEW_MODES.map(({ mode, label }) => (
              <button
                key={mode}
                type="button"
                className="dc-cal-view-btn"
                aria-pressed={viewMode === mode}
                onClick={() => handleViewModeChange(mode)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="dc-cal-nav">
            <button
              type="button"
              className="dc-cal-nav-btn"
              aria-label={t.calendar.prevPeriod}
              onClick={handlePrev}
            >
              <Icon name="chevronLeft" className="dc-icon-sm" />
            </button>
            <button
              type="button"
              className="dc-cal-nav-today"
              onClick={handleToday}
            >
              {t.calendar.today}
            </button>
            <button
              type="button"
              className="dc-cal-nav-btn"
              aria-label={t.calendar.nextPeriod}
              onClick={handleNext}
            >
              <Icon name="chevronRight" className="dc-icon-sm" />
            </button>
          </div>
        </div>

        <div className="dc-cal-body">
          {viewMode === 'agenda' ? (
            <AgendaView
              occurrences={occurrences}
              clientsById={clientsById}
              todayIso={todayIso}
              onSelectOccurrence={openEditSheet}
              onOpenProtocol={(occ) => {
                void handleOpenProtocol(occ);
              }}
              onNewAppointment={openNewSheet}
            />
          ) : viewMode === 'saptamana' ? (
            <WeekView
              anchorDate={anchorDate}
              todayIso={todayIso}
              occurrences={occurrences}
              clientsById={clientsById}
              onSelectOccurrence={openEditSheet}
              onNewAppointment={openNewSheet}
            />
          ) : (
            <MonthView
              year={anchorYear}
              month={anchorMonth}
              selectedDate={selectedDate}
              todayIso={todayIso}
              occurrences={occurrences}
              clientsById={clientsById}
              onSelectDate={setSelectedDate}
              onSelectOccurrence={openEditSheet}
              onOpenProtocol={(occ) => {
                void handleOpenProtocol(occ);
              }}
              onNewAppointment={openNewSheet}
            />
          )}
        </div>
      </section>

      <AppointmentSheet
        isOpen={sheetOpen}
        onOpenChange={(open) => {
          setSheetOpen(open);
          if (!open) {
            setEditingOccurrence(null);
            setNewDefaultDate(undefined);
          }
        }}
        occurrence={editingOccurrence}
        defaultDate={newDefaultDate}
      />

      <IcsExportDialog
        isOpen={icsOpen}
        onOpenChange={setIcsOpen}
        defaultFrom={rangeStart}
        defaultTo={rangeEnd}
      />
    </WorkspaceShell>
  );
}
