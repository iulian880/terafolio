import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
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
  selectProfile,
  useEntities,
  type ClientRecord,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { WorkspaceShell } from '../../shell/WorkspaceShell';
import { t } from '../../text/ro';
import { Button, Icon, Sheet, toast } from '../../ui';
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
import { FreeTimes, type Slot } from './FreeTimes';
import { BridgeControl, BridgeSheet, useBridgeBadge } from './bridge/BridgeControl';
import { WaitingList } from './WaitingList';
import { WorkingHours } from './WorkingHours';
import { MonthView } from './MonthView';
import { WeekView } from './WeekView';
import './calendar.css';

const VIEW_MODES: readonly { mode: CalendarViewMode; label: string }[] = [
  { mode: 'agenda', label: t.calendar.views.agenda },
  { mode: 'saptamana', label: t.calendar.views.week },
  { mode: 'luna', label: t.calendar.views.month },
];

interface CalendarNavState {
  date?: string;
  appointmentId?: string;
  openNew?: boolean;
}

function validIsoOrNull(raw: string | null): string | null {
  if (!raw) return null;
  return IsoDateSchema.safeParse(raw).success ? raw : null;
}

function parseCalendarNavState(raw: unknown): CalendarNavState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const candidate = raw as Record<string, unknown>;
  const date =
    typeof candidate.date === 'string' ? (validIsoOrNull(candidate.date) ?? undefined) : undefined;
  const appointmentId =
    typeof candidate.appointmentId === 'string' && candidate.appointmentId.length > 0
      ? candidate.appointmentId
      : undefined;
  const openNew = candidate.openNew === true ? true : undefined;
  if (!date && !appointmentId && !openNew) return null;
  return { date, appointmentId, openNew };
}

export function CalendarScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const todayIso = todayIsoDate();

  const navState = useMemo(() => parseCalendarNavState(location.state), [location.state]);

  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => readCalendarViewMode());
  const [anchorDate, setAnchorDate] = useState<string>(() => navState?.date ?? todayIso);
  const [selectedDate, setSelectedDate] = useState<string>(() => navState?.date ?? todayIso);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingOccurrence, setEditingOccurrence] = useState<ExpandedOccurrence | null>(null);
  const [slot, setSlot] = useState<Slot>();
  const [panel, setPanel] = useState<'hours' | 'waiting' | 'free' | 'menu' | 'bridge' | null>(null);
  const [waitingClient, setWaitingClient] = useState<string>();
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
  const hidden = useNamesHidden();

  const clientsById = useMemo(() => {
    const map = new Map<string, ClientRecord>();
    for (const client of selectClients({ records })) {
      if (client.deletedHlc === null) {
        map.set(client.id, visibleClient(client, hidden));
      }
    }
    return map;
  }, [records, hidden]);

  const appointments = useMemo(() => selectAppointments({ records }), [records]);
  const eligible = useMemo(
    () =>
      Array.from(clientsById.values())
        .filter((c) => c.data.status !== 'incheiat')
        .sort((a, b) => a.data.number - b.data.number),
    [clientsById],
  );
  const waitingCount = eligible.filter((c) => c.data.waiting).length;
  const phone = useMediaQuery('(max-width: 640px)');
  const bridgeBadge = useBridgeBadge();
  // Suggestions and errors from the connected calendars must not hide inside the menu.
  const attention = bridgeBadge ?? (waitingCount ? String(waitingCount) : undefined);

  // Apply one-shot navigation state (date / openNew / appointmentId) without putting dates or IDs in URL
  const actionKey = navState ? location.key : null;
  const [handledActionKey, setHandledActionKey] = useState<string | null>(null);

  if (actionKey !== null && actionKey !== handledActionKey) {
    setHandledActionKey(actionKey);
    if (navState?.date) {
      setAnchorDate(navState.date);
      setSelectedDate(navState.date);
    }
    if (navState?.openNew) {
      setEditingOccurrence(null);
      setSlot({ date: navState.date ?? selectedDate });
      setSheetOpen(true);
    } else if (navState?.appointmentId) {
      const appt = selectAppointment({ records }, navState.appointmentId);
      if (appt) {
        let occ: ExpandedOccurrence | undefined;
        if (navState.date) {
          occ = expandAppointmentOccurrences(appt.id, appt.data, navState.date, navState.date)[0];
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
          setSlot(undefined);
          setSheetOpen(true);
        }
      }
    }
  }

  useEffect(() => {
    if (!navState) return;
    void navigate('/calendar', { replace: true, state: null });
  }, [navState, navigate]);

  const handleViewModeChange = (nextMode: CalendarViewMode) => {
    setAnchorDate(selectedDate);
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
      const next = addDaysIso(anchorDate, -31);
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
      const next = addDaysIso(anchorDate, 31);
      setAnchorDate(next);
      setSelectedDate(next);
    }
  };

  const handleToday = () => {
    setAnchorDate(todayIso);
    setSelectedDate(todayIso);
  };

  const openNewSheet = (date?: string, startTime?: string) => {
    setEditingOccurrence(null);
    setSlot({ date: date ?? selectedDate, startTime });
    setSheetOpen(true);
  };

  const openEditSheet = (occ: ExpandedOccurrence) => {
    setEditingOccurrence(occ);
    setSlot(undefined);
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
      if (isActive()) {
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
          </div>
          <div className="dc-cal-header-actions">
            {phone ? (
              <Button
                variant="secondary"
                className="dc-cal-organize"
                aria-label={'Organizare' + (attention ? ' · ' + attention : '')}
                aria-haspopup="dialog"
                onPress={() => setPanel('menu')}
              >
                <Icon name="more" />
                {attention && <span>{attention}</span>}
              </Button>
            ) : (
              <Button
                variant="secondary"
                className="dc-cal-export"
                aria-label={t.calendar.exportIcs}
                onPress={() => setIcsOpen(true)}
              >
                <Icon name="download" className="dc-icon-sm" />
                <span>{t.calendar.exportIcs}</span>
              </Button>
            )}
            <Button variant="primary" onPress={() => openNewSheet()}>
              {t.calendar.newAppointment}
            </Button>
          </div>
          {!phone && (
            <div className="dc-cal-tools" role="group" aria-label="Organizare programări">
              <button
                type="button"
                onClick={() => {
                  setWaitingClient(undefined);
                  setPanel('free');
                }}
              >
                <Icon name="clock" className="dc-icon-sm" /> Ore libere
              </button>
              <button
                type="button"
                aria-label={'Lista de așteptare · ' + waitingCount}
                onClick={() => setPanel('waiting')}
              >
                <Icon name="user" className="dc-icon-sm" /> În așteptare
                {waitingCount > 0 && <span>{waitingCount}</span>}
              </button>
              <button type="button" aria-label="Program de lucru" onClick={() => setPanel('hours')}>
                <Icon name="tune" className="dc-icon-sm" /> Program
              </button>
              <BridgeControl />
            </div>
          )}
        </header>
        <div className="dc-cal-toolbar">
          <div className="dc-cal-view-switch" role="group" aria-label={t.calendar.viewsLabel}>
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
            <p className="dc-cal-period" aria-live="polite">
              {periodLabel}
            </p>
            <button
              type="button"
              className="dc-cal-nav-btn"
              aria-label={t.calendar.prevPeriod}
              onClick={handlePrev}
            >
              <Icon name="chevronLeft" className="dc-icon-sm" />
            </button>
            <button type="button" className="dc-cal-nav-today" onClick={handleToday}>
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
              calendar={selectProfile({ records }).calendar}
              onMoved={(date) => {
                setSelectedDate(date);
                setAnchorDate(date);
              }}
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
            setSlot(undefined);
          }
        }}
        occurrence={editingOccurrence}
        defaultDate={slot?.date}
        defaultStartTime={slot?.startTime}
        defaultClientId={slot?.clientId}
        defaultDurationMin={slot?.durationMin}
        onSaved={({ date }) => {
          if (
            editingOccurrence?.isRecurring &&
            date === selectAppointment({ records }, editingOccurrence.appointmentId)?.data.date
          )
            return;
          if (date < rangeStart || date > rangeEnd) setAnchorDate(date);
          setSelectedDate(date);
        }}
      />

      {panel === 'menu' && (
        <Sheet title="Organizare" isOpen onOpenChange={() => setPanel(null)}>
          <div className="more-list">
            <button
              type="button"
              onClick={() => {
                setWaitingClient(undefined);
                setPanel('free');
              }}
            >
              <Icon name="clock" />
              <span>Ore libere</span>
              <Icon name="chevronRight" />
            </button>
            <button type="button" onClick={() => setPanel('waiting')}>
              <Icon name="user" />
              <span>Lista de așteptare</span>
              {waitingCount > 0 && <small>{waitingCount}</small>}
              <Icon name="chevronRight" />
            </button>
            <button type="button" onClick={() => setPanel('hours')}>
              <Icon name="tune" />
              <span>Program de lucru</span>
              <Icon name="chevronRight" />
            </button>
            <button type="button" onClick={() => setPanel('bridge')}>
              <Icon name="refresh" />
              <span>Sincronizare Google și Apple</span>
              {bridgeBadge && <small>{bridgeBadge}</small>}
              <Icon name="chevronRight" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPanel(null);
                setIcsOpen(true);
              }}
            >
              <Icon name="download" />
              <span>{t.calendar.exportIcs}</span>
              <Icon name="chevronRight" />
            </button>
          </div>
        </Sheet>
      )}
      {panel === 'bridge' && <BridgeSheet onOpenChange={() => setPanel(null)} />}
      {panel === 'hours' && <WorkingHours close={() => setPanel(null)} />}
      {panel === 'waiting' && (
        <WaitingList
          close={() => setPanel(null)}
          clients={eligible}
          schedule={(id) => {
            setWaitingClient(id);
            setPanel('free');
          }}
        />
      )}
      {panel === 'free' && (
        <FreeTimes
          close={() => setPanel(null)}
          start={selectedDate}
          clients={clientsById}
          clientId={waitingClient}
          pick={(next) => {
            setPanel(null);
            setEditingOccurrence(null);
            setSlot(next);
            setSheetOpen(true);
          }}
        />
      )}

      <IcsExportDialog
        isOpen={icsOpen}
        onOpenChange={setIcsOpen}
        defaultFrom={rangeStart}
        defaultTo={rangeEnd}
      />
    </WorkspaceShell>
  );
}
