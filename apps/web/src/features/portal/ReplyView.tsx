import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ExpandedOccurrence } from '@terafolio/shared';
import { Button, Icon } from '../../ui';
import { calendarNow } from '../calendar/availability';
import { stamp, visitLabel } from './labels';
import { ReceivedScale } from './ReceivedScale';
import type { OfferedTime, PatientReply, PublishedPage } from './model';

const names = {
  confirmed: 'Confirmare',
  reschedule: 'Cerere de reprogramare',
  cancel: 'Cerere de anulare',
};
type Answer = PatientReply['answers'][number];
/** Is there still something to do in the calendar for this answer? */
export const undecided = ({ status }: Answer, visit?: ExpandedOccurrence) =>
  !!visit && !visit.sessionId && (status !== 'confirmed' || visit.status !== 'confirmata');

export function isAhead({ date, time }: OfferedTime) {
  const { day, minute } = calendarNow();
  return (
    date > day || (date === day && Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) > minute)
  );
}

export function ReplyView({
  clientId,
  page,
  reply,
  visitFor,
  working,
  apply,
  booked,
  book,
  onAdded,
}: {
  clientId: string;
  page: PublishedPage;
  reply: PatientReply;
  /** The booked visit behind an answer, unless it changed since it was published. */
  visitFor: (key: string) => ExpandedOccurrence | undefined;
  working: boolean;
  apply: (visit: ExpandedOccurrence, key: string, status: 'confirmed' | 'cancel') => void;
  /** Is there already a visit at the time the patient asked for? */
  booked: boolean;
  /** Adds the visit the patient asked for, or moves the given one there. */
  book: (moved?: ExpandedOccurrence) => void;
  /** After the answers to a questionnaire were kept in the dossier. */
  onAdded: () => void;
}) {
  const [cancelling, setCancelling] = useState('');
  const navigate = useNavigate();
  const outdated = reply.publishedAt !== page.publishedAt;
  const { request } = reply;
  const moving = reply.answers.flatMap(({ key, status }) => {
    const visit = status === 'reschedule' && !outdated ? visitFor(key) : undefined;
    return visit && !visit.sessionId ? [visit] : [];
  });
  const toMove = moving.length === 1 ? moving[0] : undefined;
  return (
    <div className="portal-response">
      <small>{stamp(reply.sentAt)}</small>
      {outdated && <p>Răspunsul se referă la o versiune anterioară.</p>}
      {reply.scales?.map((filled) => (
        <ReceivedScale key={filled.scale} clientId={clientId} filled={filled} onAdded={onAdded} />
      ))}
      {request && (
        <div>
          <strong>Cere o programare</strong>
          <p>
            {visitLabel(request.date, request.time)}
            {!outdated && page.times && ` · ${page.times.duration} min`}
          </p>
          {booked ? (
            <p className="portal-added">
              <Icon name="checkCircle" className="tf-icon-sm" />
              <span>În calendar</span>
            </p>
          ) : outdated ? null : !isAhead(request) ? (
            <p>Ora cerută a trecut.</p>
          ) : (
            <div className="case-actions">
              {toMove && (
                <Button
                  size="sm"
                  variant="primary"
                  isDisabled={working}
                  onPress={() => book(toMove)}
                >
                  Mută aici ședința din {visitLabel(toMove.effectiveDate, toMove.startTime)}
                </Button>
              )}
              <Button
                size="sm"
                variant={toMove ? 'secondary' : 'primary'}
                isDisabled={working}
                onPress={() => book()}
              >
                {toMove ? 'Adaugă o ședință separată' : 'Adaugă în calendar'}
              </Button>
            </div>
          )}
        </div>
      )}
      {reply.answers.map((answer, i) => {
        const { key, status } = answer;
        const published = page.visits.find((visit) => visit.key === key);
        const visit = published && !outdated ? visitFor(key) : undefined;
        return (
          <div key={key + i}>
            <strong>{names[status]}</strong>
            <p>
              {published
                ? visitLabel(published.date, published.time)
                : 'Programare din versiunea anterioară'}
            </p>
            {visit && undecided(answer, visit) && status === 'confirmed' && (
              <Button
                size="sm"
                variant="primary"
                isDisabled={working}
                onPress={() => apply(visit, key, status)}
              >
                Confirmă în calendar
              </Button>
            )}
            {visit && undecided(answer, visit) && status === 'reschedule' && (
              <Button
                size="sm"
                variant="primary"
                onPress={() =>
                  void navigate('/calendar', {
                    state: { date: visit.effectiveDate, appointmentId: visit.appointmentId },
                  })
                }
              >
                Deschide programarea
              </Button>
            )}
            {visit && undecided(answer, visit) && status === 'cancel' && (
              <Button
                size="sm"
                isDisabled={working}
                variant={cancelling === key ? 'danger' : 'secondary'}
                onPress={() =>
                  cancelling === key ? apply(visit, key, status) : setCancelling(key)
                }
              >
                {cancelling === key ? 'Confirmă anularea' : 'Anulează în calendar'}
              </Button>
            )}
          </div>
        );
      })}
      {reply.note && <p>{reply.note}</p>}
      {reply.work && (
        <div>
          <strong>Răspuns la fișă</strong>
          <p>{reply.work}</p>
        </div>
      )}
    </div>
  );
}
