import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useShallow } from 'zustand/react/shallow';
import {
  addDaysIso,
  compareIsoDate,
  expandAppointmentOccurrences,
  type ExpandedOccurrence,
} from '@terafolio/shared';
import { markAttendanceAndOpenProtocol } from '../../local/appointments';
import { selectAppointmentsForClient, useEntities } from '../../local/entities';
import { todayIsoDate } from '../../local/numbering';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Button, Icon, toast } from '../../ui';
import { SwipeAppointment } from '../calendar/SwipeAppointment';
import { AppointmentSheet } from '../calendar/AppointmentSheet';

function displayDate(iso: string) {
  return iso.split('-').reverse().join('.');
}

function compareUpcoming(a: ExpandedOccurrence, b: ExpandedOccurrence): number {
  return (
    compareIsoDate(a.effectiveDate, b.effectiveDate) ||
    a.startTime.localeCompare(b.startTime) ||
    a.appointmentId.localeCompare(b.appointmentId)
  );
}

function compareHistory(a: ExpandedOccurrence, b: ExpandedOccurrence): number {
  return (
    compareIsoDate(b.effectiveDate, a.effectiveDate) ||
    b.startTime.localeCompare(a.startTime) ||
    b.appointmentId.localeCompare(a.appointmentId)
  );
}

export function AppointmentsTab({ clientId }: { clientId: string }) {
  const appointments = useEntities(
    useShallow((state) => selectAppointmentsForClient(state, clientId)),
  );
  const navigate = useNavigate();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingOccurrence, setEditingOccurrence] = useState<ExpandedOccurrence | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const headingPrefix = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const today = todayIsoDate();

  const { upcoming, history } = useMemo(() => {
    const rangeStart = addDaysIso(today, -90);
    const rangeEnd = addDaysIso(today, 90);
    const nextUpcoming: ExpandedOccurrence[] = [];
    const nextHistory: ExpandedOccurrence[] = [];

    for (const appt of appointments) {
      const expanded = expandAppointmentOccurrences(appt.id, appt.data, rangeStart, rangeEnd);
      for (const occ of expanded) {
        if (compareIsoDate(occ.effectiveDate, today) >= 0) {
          nextUpcoming.push(occ);
        } else {
          nextHistory.push(occ);
        }
      }
    }

    nextUpcoming.sort(compareUpcoming);
    nextHistory.sort(compareHistory);
    return { upcoming: nextUpcoming, history: nextHistory };
  }, [appointments, today]);

  const openNew = () => {
    setEditingOccurrence(null);
    setSheetOpen(true);
  };

  const openEdit = (occ: ExpandedOccurrence) => {
    setEditingOccurrence(occ);
    setSheetOpen(true);
  };

  const handleOpenProtocol = async (occ: ExpandedOccurrence) => {
    if (busyRef.current || !vault.isUnlocked()) return;
    const startEpoch = vault.epoch;
    const isActive = () => mountedRef.current && vault.isUnlocked() && vault.epoch === startEpoch;
    busyRef.current = true;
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
      busyRef.current = false;
      if (!isActive()) return;
      void navigate('/protocoale/' + sessionId);
    } catch {
      busyRef.current = false;
      if (isActive()) {
        toast(t.command.createError, { tone: 'danger' });
      }
    }
  };

  const renderOccurrence = (occ: ExpandedOccurrence) => {
    const isToday = occ.effectiveDate === today;
    const key = `${occ.appointmentId}:${occ.originalDate}`;
    return (
      <li key={key} className="tf-dossier-appt-item">
        <SwipeAppointment occurrence={occ}>
          <button type="button" className="tf-dossier-appt-card" onClick={() => openEdit(occ)}>
            <span className="tf-dossier-appt-top">
              <span className="tf-dossier-appt-when">
                <time className="tf-dossier-number" dateTime={occ.effectiveDate}>
                  {displayDate(occ.effectiveDate)}
                </time>
                {isToday ? <span className="tf-today-badge">{t.calendar.todayBadge}</span> : null}
                <span className="tf-dossier-appt-time">
                  {occ.startTime}–{occ.endTime}
                </span>
                {occ.isRecurring ? (
                  <span
                    className="tf-appt-repeat"
                    aria-label={t.calendar.recurringBadge}
                    title={t.calendar.recurringBadge}
                  >
                    <Icon name="repeat" className="tf-icon-sm" />
                  </span>
                ) : null}
              </span>
              <span className="tf-appt-status" data-appt-status={occ.status}>
                {t.calendar.status[occ.status]}
              </span>
            </span>
            {occ.note.trim() ? (
              <span className="tf-dossier-appt-note muted">{occ.note.trim()}</span>
            ) : null}
          </button>

          {occ.status === 'efectuata' ? (
            <div className="tf-dossier-appt-actions">
              <button
                type="button"
                className="tf-dossier-appt-protocol-btn"
                onClick={() => void handleOpenProtocol(occ)}
              >
                <Icon name="fileText" className="tf-icon-sm" />
                <span>{t.calendar.actions.openProtocol}</span>
              </button>
            </div>
          ) : null}
        </SwipeAppointment>
      </li>
    );
  };

  const isEmpty = upcoming.length === 0 && history.length === 0;
  const upcomingHeadingId = `${headingPrefix}-upcoming`;
  const historyHeadingId = `${headingPrefix}-history`;

  return (
    <div className="tf-dossier-appts">
      {isEmpty ? (
        <div className="tf-dossier-empty">
          <h3>{t.calendar.emptyDossierTitle}</h3>
          <p className="muted">{t.calendar.emptyDossierDescription}</p>
          <Button variant="primary" onPress={openNew}>
            {t.calendar.newAppointment}
          </Button>
        </div>
      ) : (
        <>
          <div className="tf-dossier-appts-header">
            <Button variant="primary" onPress={openNew}>
              {t.calendar.newAppointment}
            </Button>
          </div>

          {upcoming.length > 0 ? (
            <section className="tf-dossier-appts-group" aria-labelledby={upcomingHeadingId}>
              <h3 id={upcomingHeadingId} className="tf-dossier-appts-heading">
                Următoarele
              </h3>
              <ul className="tf-dossier-appts-list">{upcoming.map(renderOccurrence)}</ul>
            </section>
          ) : null}

          {history.length > 0 ? (
            <section className="tf-dossier-appts-group" aria-labelledby={historyHeadingId}>
              <h3 id={historyHeadingId} className="tf-dossier-appts-heading">
                Istoric recent
              </h3>
              <ul className="tf-dossier-appts-list">{history.map(renderOccurrence)}</ul>
            </section>
          ) : null}
        </>
      )}

      <AppointmentSheet
        isOpen={sheetOpen}
        onOpenChange={setSheetOpen}
        occurrence={editingOccurrence}
        defaultClientId={editingOccurrence ? undefined : clientId}
      />
    </div>
  );
}
