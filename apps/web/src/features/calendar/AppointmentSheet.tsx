import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  APPOINTMENT_STATUSES,
  DEFAULT_APPOINTMENT_TZ,
  IsoDateSchema,
  LocalTimeSchema,
  type AppointmentSeries,
  type AppointmentStatus,
  type ExpandedOccurrence,
  type RecurrenceFreq,
} from '@dc/shared';
import {
  cancelAppointment,
  createAppointmentRecord,
  markAttendanceAndOpenProtocol,
  updateAppointmentOccurrence,
  updateAppointmentSeries,
} from '../../local/appointments';
import {
  selectAppointment,
  selectAppointments,
  selectClients,
  selectProfile,
  selectSession,
  selectSessionsForClient,
  useEntities,
} from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { useNamesHidden, visibleClient } from '../../shell/discretion';
import { t } from '../../text/ro';
import {
  AutoGrowTextarea,
  Button,
  Icon,
  SelectField,
  Sheet,
  TextField,
  toast,
  type SelectOption,
} from '../../ui';
import { ConflictBanner } from '../conflicts/ConflictBanner';
import { checkAvailability } from './availability';
import { formatAppointmentClient, formatRomanianDayHeading } from './calendar-utils';
import { deleteWithUndo } from './delete-with-undo';
import './calendar.css';

export interface AppointmentSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  /** Mod editare: ocurența expandată selectată (lipsă = mod creare). */
  occurrence?: ExpandedOccurrence | null;
  /** Preselectează clientul în modul creare (ex. din tabul Programări al dosarului). */
  defaultClientId?: string;
  /** Preselectează data YYYY-MM-DD în modul creare (ex. click pe o zi din Calendar). */
  defaultDate?: string;
  /** Preselectează ora HH:mm în modul creare (implicit '10:00'). */
  defaultStartTime?: string;
}

type RecurrenceChoice = 'none' | RecurrenceFreq;
type SeriesEndChoice = 'none' | 'until' | 'count';
type EditScope = 'occurrence' | 'series';
type PendingConfirm = null | 'cancel' | 'delete';

interface FormErrors {
  clientId?: string;
  date?: string;
  startTime?: string;
  duration?: string;
  seriesUntil?: string;
  seriesCount?: string;
}

const STATUS_OPTIONS: readonly SelectOption<AppointmentStatus>[] = APPOINTMENT_STATUSES.map(
  (value) => ({
    value,
    label: t.calendar.status[value],
  }),
);

const RECURRENCE_OPTIONS: readonly SelectOption<RecurrenceChoice>[] = [
  { value: 'none', label: t.calendar.recurrence.none },
  { value: 'weekly', label: t.calendar.recurrence.weekly },
  { value: 'biweekly', label: t.calendar.recurrence.biweekly },
];

const SERIES_END_OPTIONS: readonly SelectOption<SeriesEndChoice>[] = [
  { value: 'none', label: t.calendar.seriesEnd.never },
  { value: 'until', label: t.calendar.seriesEnd.until },
  { value: 'count', label: t.calendar.seriesEnd.count },
];

export function AppointmentSheet(props: AppointmentSheetProps) {
  if (!props.isOpen) return null;
  const contentKey = props.occurrence
    ? `${props.occurrence.appointmentId}:${props.occurrence.originalDate}`
    : `new:${props.defaultClientId ?? ''}:${props.defaultDate ?? ''}:${props.defaultStartTime ?? ''}`;
  return <AppointmentSheetContent key={contentKey} {...props} />;
}

function AppointmentSheetContent({
  isOpen,
  onOpenChange,
  occurrence = null,
  defaultClientId,
  defaultDate,
  defaultStartTime,
}: AppointmentSheetProps) {
  const navigate = useNavigate();
  const isEdit = occurrence !== null;

  const records = useEntities((s) => s.records);
  const appointment = useEntities((s) =>
    occurrence ? selectAppointment(s, occurrence.appointmentId) : undefined,
  );
  const defaultDurationMin = useEntities((s) => selectProfile(s).defaultDurationMin);

  const isRecurring = Boolean(isEdit && appointment && appointment.data.series !== null);

  const eligibleClients = useMemo(() => {
    const all = selectClients({ records });
    const pinnedId = isEdit ? appointment?.data.clientId : defaultClientId;
    const filtered = all.filter(
      (c) =>
        c.deletedHlc === null &&
        (c.data.status === 'activ' || c.data.status === 'pauza' || c.id === pinnedId),
    );
    filtered.sort(
      (a, b) => a.data.number - b.data.number || a.data.code.localeCompare(b.data.code),
    );
    return filtered;
  }, [records, isEdit, appointment?.data.clientId, defaultClientId]);

  const hidden = useNamesHidden();
  const clientOptions = useMemo<readonly SelectOption<string>[]>(
    () =>
      eligibleClients.map((c) => ({
        value: c.id,
        label: formatAppointmentClient(visibleClient(c, hidden)),
      })),
    [eligibleClients, hidden],
  );

  const initialSeries = appointment?.data.series ?? null;

  const [scope, setScope] = useState<EditScope>(() => (isRecurring ? 'occurrence' : 'series'));
  const [clientId, setClientId] = useState<string>(() => {
    if (isEdit && appointment) return appointment.data.clientId;
    if (defaultClientId && eligibleClients.some((c) => c.id === defaultClientId)) {
      return defaultClientId;
    }
    return '';
  });
  const [date, setDate] = useState<string>(() => {
    if (isEdit && occurrence) {
      if (isRecurring && appointment) {
        return (
          appointment.data.overrides[occurrence.originalDate]?.date ?? occurrence.effectiveDate
        );
      }
      return appointment?.data.date ?? occurrence.effectiveDate;
    }
    return defaultDate ?? todayIsoDate();
  });
  const [startTime, setStartTime] = useState<string>(() => {
    if (isEdit && occurrence) {
      if (isRecurring && appointment) {
        return (
          appointment.data.overrides[occurrence.originalDate]?.startTime ??
          appointment.data.startTime
        );
      }
      return appointment?.data.startTime ?? occurrence.startTime;
    }
    return defaultStartTime ?? '10:00';
  });
  const [duration, setDuration] = useState<string>(() => {
    if (isEdit && occurrence) {
      if (isRecurring && appointment) {
        return String(
          appointment.data.overrides[occurrence.originalDate]?.durationMin ??
            appointment.data.durationMin,
        );
      }
      return String(appointment?.data.durationMin ?? occurrence.durationMin);
    }
    return String(defaultDurationMin);
  });
  const [status, setStatus] = useState<AppointmentStatus>(() => {
    if (isEdit && occurrence) {
      if (isRecurring && appointment) {
        return (
          appointment.data.overrides[occurrence.originalDate]?.status ?? appointment.data.status
        );
      }
      return appointment?.data.status ?? occurrence.status;
    }
    return 'programata';
  });
  const [note, setNote] = useState<string>(() => {
    if (isEdit && occurrence) {
      if (isRecurring && appointment) {
        return appointment.data.overrides[occurrence.originalDate]?.note ?? appointment.data.note;
      }
      return appointment?.data.note ?? occurrence.note;
    }
    return '';
  });
  const [recurrence, setRecurrence] = useState<RecurrenceChoice>(
    () => initialSeries?.freq ?? 'none',
  );
  const [seriesEnd, setSeriesEnd] = useState<SeriesEndChoice>(() => {
    if (initialSeries?.until) return 'until';
    if (initialSeries?.count) return 'count';
    return 'none';
  });
  const [seriesUntil, setSeriesUntil] = useState<string>(() => initialSeries?.until ?? '');
  const [seriesCount, setSeriesCount] = useState<string>(() =>
    initialSeries?.count ? String(initialSeries.count) : '10',
  );

  const [errors, setErrors] = useState<FormErrors>({});
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [busy, setBusy] = useState(false);

  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const [syncedRecordNote, setSyncedRecordNote] = useState(appointment?.data.note ?? '');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync note if resolved externally (e.g., via ConflictSheet) while editing series/single appointment
  if (appointment && appointment.data.note !== syncedRecordNote) {
    setSyncedRecordNote(appointment.data.note);
    if (!isRecurring || scope === 'series') {
      setNote(appointment.data.note);
    }
  }

  const storedSessionId = useMemo(() => {
    if (!isEdit || !appointment || !occurrence) return null;
    return isRecurring
      ? (appointment.data.overrides[occurrence.originalDate]?.sessionId ?? null)
      : appointment.data.sessionId;
  }, [isEdit, appointment, occurrence, isRecurring]);

  const candidateSessionId = storedSessionId ?? occurrence?.sessionId ?? null;

  const linkedSession = useEntities((s) => {
    if (!isEdit || !appointment) return undefined;
    if (candidateSessionId) {
      const direct = selectSession(s, candidateSessionId);
      if (direct) return direct;
    }
    if (!isRecurring) {
      return selectSessionsForClient(s, appointment.data.clientId).find(
        (sess) => sess.data.appointmentId === appointment.id,
      );
    }
    return undefined;
  });

  const effectiveStatus: AppointmentStatus = useMemo(() => {
    if (!appointment || !occurrence) return 'programata';
    return isRecurring
      ? (appointment.data.overrides[occurrence.originalDate]?.status ?? appointment.data.status)
      : appointment.data.status;
  }, [appointment, occurrence, isRecurring]);

  const handleOpenChange = (next: boolean) => {
    if (!next && busyRef.current) return;
    onOpenChange(next);
  };

  const handleScopeChange = (nextScope: EditScope) => {
    if (!appointment || !occurrence || nextScope === scope) return;
    setScope(nextScope);
    setErrors({});
    setPendingConfirm(null);

    if (nextScope === 'occurrence') {
      const ov = appointment.data.overrides[occurrence.originalDate];
      setDate(ov?.date ?? occurrence.originalDate);
      setStartTime(ov?.startTime ?? appointment.data.startTime);
      setDuration(String(ov?.durationMin ?? appointment.data.durationMin));
      setStatus(ov?.status ?? appointment.data.status);
      setNote(ov?.note ?? appointment.data.note);
    } else {
      const s = appointment.data.series;
      setClientId(appointment.data.clientId);
      setDate(appointment.data.date);
      setStartTime(appointment.data.startTime);
      setDuration(String(appointment.data.durationMin));
      setStatus(appointment.data.status);
      setNote(appointment.data.note);
      setRecurrence(s?.freq ?? 'none');
      setSeriesEnd(s?.until ? 'until' : s?.count ? 'count' : 'none');
      setSeriesUntil(s?.until ?? '');
      setSeriesCount(s?.count ? String(s.count) : '10');
    }
  };

  const showRecurrenceControls = !isEdit || !isRecurring || scope === 'series';

  const [showTimes, setShowTimes] = useState(false);
  const [openedAt] = useState(() => {
    const now = new Date();
    const [hour, minute] = new Intl.DateTimeFormat('en-GB', {
      timeZone: DEFAULT_APPOINTMENT_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .format(now)
      .split(':')
      .map(Number);
    return { day: todayIsoDate(now), minute: (hour ?? 0) * 60 + (minute ?? 0) };
  });
  const schedule = useMemo(() => {
    const nextErrors: FormErrors = {};

    const trimmedDate = date.trim();
    if (!IsoDateSchema.safeParse(trimmedDate).success) {
      nextErrors.date = t.calendar.validation.dateInvalid;
    }

    const trimmedTime = startTime.trim();
    if (!LocalTimeSchema.safeParse(trimmedTime).success) {
      nextErrors.startTime = t.calendar.validation.timeInvalid;
    }

    const trimmedDur = duration.trim();
    let parsedDuration = defaultDurationMin;
    if (!/^\d+$/.test(trimmedDur)) {
      nextErrors.duration = t.calendar.validation.durationRange;
    } else {
      const n = Number(trimmedDur);
      if (n < 10 || n > 240) {
        nextErrors.duration = t.calendar.validation.durationRange;
      } else {
        parsedDuration = n;
      }
    }

    let builtSeries: AppointmentSeries | null = null;
    if (showRecurrenceControls && recurrence !== 'none') {
      if (seriesEnd === 'until') {
        const trimmedUntil = seriesUntil.trim();
        if (
          !IsoDateSchema.safeParse(trimmedUntil).success ||
          (IsoDateSchema.safeParse(trimmedDate).success && trimmedUntil < trimmedDate)
        ) {
          nextErrors.seriesUntil = t.calendar.validation.untilInvalid;
        } else {
          builtSeries = { freq: recurrence, until: trimmedUntil, count: null };
        }
      } else if (seriesEnd === 'count') {
        const trimmedCount = seriesCount.trim();
        if (!/^\d+$/.test(trimmedCount)) {
          nextErrors.seriesCount = t.calendar.validation.countRange;
        } else {
          const cnt = Number(trimmedCount);
          if (cnt < 1 || cnt > 260) {
            nextErrors.seriesCount = t.calendar.validation.countRange;
          } else {
            builtSeries = { freq: recurrence, until: null, count: cnt };
          }
        }
      } else {
        builtSeries = { freq: recurrence, until: null, count: null };
      }
    }

    return { nextErrors, trimmedDate, trimmedTime, parsedDuration, builtSeries };
  }, [
    date,
    startTime,
    duration,
    defaultDurationMin,
    showRecurrenceControls,
    recurrence,
    seriesEnd,
    seriesUntil,
    seriesCount,
  ]);

  const availability = useMemo(() => {
    if (Object.keys(schedule.nextErrors).length > 0) return null;
    const activeClients = new Set(
      selectClients({ records })
        .filter((c) => c.deletedHlc === null)
        .map((c) => c.id),
    );
    const bookings = selectAppointments({ records }).filter((a) =>
      activeClients.has(a.data.clientId),
    );
    const editing = occurrence
      ? {
          id: occurrence.appointmentId,
          originalDate: scope === 'occurrence' ? occurrence.originalDate : undefined,
        }
      : undefined;
    const earliest = schedule.trimmedDate === openedAt.day ? openedAt.minute : 0;
    return checkAvailability(
      {
        date: schedule.trimmedDate,
        startTime: schedule.trimmedTime,
        durationMin: schedule.parsedDuration,
        series: schedule.builtSeries,
        status,
      },
      bookings,
      editing,
      earliest,
    );
  }, [schedule, records, occurrence, scope, status, openedAt]);

  const handleSave = () => {
    if (busyRef.current || !vault.isUnlocked()) return;
    const { trimmedDate, trimmedTime, parsedDuration, builtSeries } = schedule;
    const nextErrors = { ...schedule.nextErrors };
    if (showRecurrenceControls && !clientId) {
      nextErrors.clientId = t.calendar.validation.clientRequired;
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setErrors({});
    const trimmedNote = note.trim();

    if (!isEdit) {
      createAppointmentRecord({
        clientId,
        date: trimmedDate,
        startTime: trimmedTime,
        durationMin: parsedDuration,
        status,
        note: trimmedNote,
        series: builtSeries,
      });
      toast(t.calendar.toasts.created, { tone: 'success' });
      onOpenChange(false);
      return;
    }

    if (!appointment || !occurrence) return;

    if (isRecurring && scope === 'occurrence') {
      updateAppointmentOccurrence(appointment.id, occurrence.originalDate, {
        date: trimmedDate,
        startTime: trimmedTime,
        durationMin: parsedDuration,
        status,
        note: trimmedNote,
      });
    } else {
      updateAppointmentSeries(appointment.id, {
        clientId,
        date: trimmedDate,
        startTime: trimmedTime,
        durationMin: parsedDuration,
        status,
        note: trimmedNote,
        series: builtSeries,
      });
    }

    toast(t.calendar.toasts.updated, { tone: 'success' });
    onOpenChange(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    handleSave();
  };

  const handleOpenOrMarkProtocol = async () => {
    if (!appointment || !occurrence || busyRef.current) return;
    if (!vault.isUnlocked()) return;

    const startEpoch = vault.epoch;
    const isActive = () => mountedRef.current && vault.isUnlocked() && vault.epoch === startEpoch;

    busyRef.current = true;
    setBusy(true);

    try {
      const liveEffectiveDate =
        (isRecurring ? appointment.data.overrides[occurrence.originalDate]?.date : undefined) ??
        occurrence.effectiveDate;

      const sessionId = await markAttendanceAndOpenProtocol(
        {
          appointmentId: appointment.id,
          clientId: appointment.data.clientId,
          originalDate: occurrence.originalDate,
          effectiveDate: liveEffectiveDate,
          isRecurring,
          sessionId: candidateSessionId,
        },
        { isActive },
      );

      busyRef.current = false;
      if (!isActive()) return;
      setBusy(false);
      onOpenChange(false);
      navigate(`/protocoale/${sessionId}`);
    } catch {
      busyRef.current = false;
      if (isActive()) {
        setBusy(false);
        toast(t.command.createError, { tone: 'danger' });
      }
    }
  };

  const handleConfirmAction = () => {
    if (!appointment || !occurrence || !pendingConfirm || busyRef.current) return;
    if (!vault.isUnlocked()) return;

    if (pendingConfirm === 'cancel') {
      cancelAppointment(
        appointment.id,
        isRecurring ? scope : 'series',
        isRecurring ? occurrence.originalDate : undefined,
      );
      toast(t.calendar.toasts.statusUpdated, { tone: 'success' });
      onOpenChange(false);
      return;
    }

    deleteWithUndo(occurrence, isRecurring && scope === 'series');
    onOpenChange(false);
  };

  if (
    isEdit &&
    (!appointment ||
      isRecurring !== occurrence.isRecurring ||
      (isRecurring && appointment.data.overrides[occurrence.originalDate]?.deleted))
  ) {
    return (
      <Sheet
        isOpen={isOpen}
        onOpenChange={handleOpenChange}
        title={t.calendar.editAppointmentTitle}
        footer={
          <Button variant="secondary" onPress={() => handleOpenChange(false)}>
            {t.common.close}
          </Button>
        }
      >
        <p className="muted">{t.errors.not_found}</p>
      </Sheet>
    );
  }

  const noClientsAvailable = !isEdit && eligibleClients.length === 0;
  const canShowCancelButton =
    isEdit &&
    appointment &&
    (isRecurring && scope === 'series'
      ? appointment.data.status !== 'anulata'
      : effectiveStatus !== 'anulata');

  const cancelButtonLabel = !isRecurring
    ? t.calendar.actions.cancelAppointment
    : scope === 'occurrence'
      ? t.calendar.actions.cancelOccurrence
      : t.calendar.actions.cancelSeries;

  const confirmMessage =
    pendingConfirm === 'cancel'
      ? !isRecurring
        ? t.calendar.confirmCancelAppointment
        : scope === 'occurrence'
          ? t.calendar.confirmCancelOccurrence
          : t.calendar.confirmCancelSeries
      : !isRecurring
        ? t.calendar.confirmDeleteAppointment
        : scope === 'occurrence'
          ? t.calendar.confirmDeleteOccurrence
          : t.calendar.confirmDeleteSeries;

  return (
    <Sheet
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      title={isEdit ? t.calendar.editAppointmentTitle : t.calendar.newAppointmentTitle}
      isDismissable={!busy}
      footer={
        <>
          <Button variant="secondary" isDisabled={busy} onPress={() => handleOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" isDisabled={noClientsAvailable || busy} onPress={handleSave}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <form className="dc-appt-form" onSubmit={handleSubmit} noValidate>
        {isEdit && appointment && appointment.conflicts.length > 0 ? (
          <ConflictBanner record={appointment} />
        ) : null}

        {isEdit && isRecurring ? (
          <div className="dc-appt-scope">
            <span className="dc-appt-scope-label" id="dc-appt-scope-label">
              {t.calendar.editScopeLabel}
            </span>
            <div
              className="dc-appt-scope-group"
              role="radiogroup"
              aria-labelledby="dc-appt-scope-label"
            >
              <button
                type="button"
                role="radio"
                className="dc-appt-scope-btn"
                aria-checked={scope === 'occurrence'}
                disabled={busy}
                onClick={() => handleScopeChange('occurrence')}
              >
                {t.calendar.editScope.single}
              </button>
              <button
                type="button"
                role="radio"
                className="dc-appt-scope-btn"
                aria-checked={scope === 'series'}
                disabled={busy}
                onClick={() => handleScopeChange('series')}
              >
                {t.calendar.editScope.series}
              </button>
            </div>
          </div>
        ) : null}

        {noClientsAvailable ? (
          <div className="dc-appt-empty-clients">
            <p>{t.calendar.noClientsHint}</p>
            <Link to="/biblioteca" onClick={() => onOpenChange(false)}>
              {t.calendar.goToLibrary}
            </Link>
          </div>
        ) : (
          <SelectField
            label={t.calendar.fields.client}
            value={clientId}
            onChange={(value) => {
              setClientId(value);
              if (errors.clientId) setErrors((prev) => ({ ...prev, clientId: undefined }));
            }}
            options={clientOptions}
            placeholder={t.calendar.selectClientPlaceholder}
            disabled={busy || (isEdit && isRecurring && scope === 'occurrence')}
            errorMessage={errors.clientId}
          />
        )}

        <div className="field-pair">
          <TextField
            label={t.calendar.fields.date}
            className="dc-field-mono"
            type="date"
            value={date}
            onChange={(value) => {
              setDate(value);
              if (errors.date) setErrors((prev) => ({ ...prev, date: undefined }));
            }}
            isDisabled={busy || noClientsAvailable}
            errorMessage={errors.date}
          />
          <TextField
            label={t.calendar.fields.startTime}
            className="dc-field-mono"
            type="time"
            value={startTime}
            onChange={(value) => {
              setStartTime(value);
              if (errors.startTime) setErrors((prev) => ({ ...prev, startTime: undefined }));
            }}
            isDisabled={busy || noClientsAvailable}
            errorMessage={errors.startTime}
          />
        </div>

        <div className="field-pair">
          <TextField
            label={t.calendar.fields.duration}
            className="dc-field-mono"
            type="number"
            inputMode="numeric"
            value={duration}
            onChange={(value) => {
              setDuration(value);
              if (errors.duration) setErrors((prev) => ({ ...prev, duration: undefined }));
            }}
            isDisabled={busy || noClientsAvailable}
            errorMessage={errors.duration}
          />
          <SelectField
            label={t.calendar.fields.status}
            value={status}
            onChange={setStatus}
            options={STATUS_OPTIONS}
            disabled={busy || noClientsAvailable}
          />
        </div>

        {showRecurrenceControls ? (
          <>
            <SelectField
              label={t.calendar.recurrenceLabel}
              value={recurrence}
              onChange={(val) => {
                setRecurrence(val);
                if (val === 'none') {
                  setErrors((prev) => ({
                    ...prev,
                    seriesUntil: undefined,
                    seriesCount: undefined,
                  }));
                }
              }}
              options={RECURRENCE_OPTIONS}
              disabled={busy || noClientsAvailable}
            />

            {recurrence !== 'none' ? (
              <div className="field-pair">
                <SelectField
                  label={t.calendar.seriesEndLabel}
                  value={seriesEnd}
                  onChange={(val) => {
                    setSeriesEnd(val);
                    setErrors((prev) => ({
                      ...prev,
                      seriesUntil: undefined,
                      seriesCount: undefined,
                    }));
                  }}
                  options={SERIES_END_OPTIONS}
                  disabled={busy || noClientsAvailable}
                />

                {seriesEnd === 'until' ? (
                  <TextField
                    label={t.calendar.seriesUntilLabel}
                    className="dc-field-mono"
                    type="date"
                    value={seriesUntil}
                    onChange={(value) => {
                      setSeriesUntil(value);
                      if (errors.seriesUntil) {
                        setErrors((prev) => ({ ...prev, seriesUntil: undefined }));
                      }
                    }}
                    isDisabled={busy || noClientsAvailable}
                    errorMessage={errors.seriesUntil}
                  />
                ) : null}

                {seriesEnd === 'count' ? (
                  <TextField
                    label={t.calendar.seriesCountLabel}
                    className="dc-field-mono"
                    type="number"
                    inputMode="numeric"
                    value={seriesCount}
                    onChange={(value) => {
                      setSeriesCount(value);
                      if (errors.seriesCount) {
                        setErrors((prev) => ({ ...prev, seriesCount: undefined }));
                      }
                    }}
                    isDisabled={busy || noClientsAvailable}
                    errorMessage={errors.seriesCount}
                  />
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        {availability && !noClientsAvailable && (
          <div
            className="dc-appt-availability"
            data-warning={availability.conflict ? 'true' : undefined}
          >
            <div role="status" aria-atomic="true">
              {availability.conflict ? (
                <p className="dc-appt-warning">
                  <Icon name="alertTriangle" className="dc-icon-sm" />
                  <span>
                    <strong>Suprapunere</strong> ·{' '}
                    {formatRomanianDayHeading(availability.conflict.effectiveDate, todayIsoDate())},{' '}
                    {availability.conflict.startTime}–{availability.conflict.endTime}. Poți salva și
                    așa.
                  </span>
                </p>
              ) : null}
            </div>
            {!availability.conflict && (
              <div className="dc-appt-end">
                <span>
                  <Icon name="clock" className="dc-icon-sm" /> Până la {availability.endTime}
                </span>
                <button
                  type="button"
                  aria-expanded={showTimes}
                  disabled={busy}
                  onClick={() => setShowTimes(!showTimes)}
                >
                  Ore libere
                  <Icon name="chevronRight" className="dc-icon-sm" />
                </button>
              </div>
            )}
            {(availability.conflict || showTimes) &&
              (availability.alternatives.length ? (
                <div className="dc-appt-choices" role="group" aria-label="Ore libere">
                  {availability.alternatives.map((time) => (
                    <button
                      type="button"
                      key={time}
                      disabled={busy}
                      onClick={() => {
                        setStartTime(time);
                        setShowTimes(false);
                        setErrors((prev) => ({ ...prev, startTime: undefined }));
                      }}
                    >
                      {time}
                    </button>
                  ))}
                </div>
              ) : (
                <p>Nu am găsit alte ore libere între 08:00 și 20:00.</p>
              ))}
            {availability.checkedThrough && (
              <p>
                Seria a fost verificată până la{' '}
                {formatRomanianDayHeading(
                  availability.checkedThrough,
                  todayIsoDate(),
                ).toLowerCase()}
                .
              </p>
            )}
          </div>
        )}

        <AutoGrowTextarea
          label={t.calendar.fields.note}
          value={note}
          onChange={setNote}
          placeholder={t.calendar.fields.notePlaceholder}
          rows={3}
          maxLength={5000}
          disabled={busy || noClientsAvailable}
        />

        {isEdit && appointment && occurrence ? (
          <>
            {linkedSession || effectiveStatus !== 'anulata' ? (
              <div className="dc-appt-quick-actions">
                <Button
                  variant="secondary"
                  loading={busy}
                  isDisabled={busy}
                  onPress={() => {
                    void handleOpenOrMarkProtocol();
                  }}
                >
                  {linkedSession
                    ? t.calendar.actions.openProtocol
                    : t.calendar.actions.markAndOpenProtocol}
                </Button>
              </div>
            ) : null}

            <div className="dc-appt-danger-zone">
              {pendingConfirm ? (
                <div className="dc-appt-confirm" role="alert">
                  <p>{confirmMessage}</p>
                  <div className="dc-appt-confirm-actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      isDisabled={busy}
                      onPress={() => setPendingConfirm(null)}
                    >
                      {t.common.cancel}
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      isDisabled={busy}
                      onPress={handleConfirmAction}
                    >
                      {t.common.confirm}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="dc-appt-danger-actions">
                  {canShowCancelButton ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      isDisabled={busy}
                      onPress={() => setPendingConfirm('cancel')}
                    >
                      {cancelButtonLabel}
                    </Button>
                  ) : null}
                  <Button
                    variant="danger"
                    size="sm"
                    isDisabled={busy}
                    onPress={() => setPendingConfirm('delete')}
                  >
                    {!isRecurring
                      ? t.calendar.actions.delete
                      : scope === 'occurrence'
                        ? t.calendar.deleteScopeSingle
                        : t.calendar.deleteScopeSeries}
                  </Button>
                </div>
              )}
            </div>
          </>
        ) : null}
      </form>
    </Sheet>
  );
}
