import { useState } from 'react';
import { todayIsoDate } from '../../local/numbering';
import { Icon } from '../../ui';
import type { checkAvailability } from './availability';
import { formatRomanianDayHeading } from './calendar-utils';

type Props = {
  result: ReturnType<typeof checkAvailability>;
  busy?: boolean;
  onChoose: (time: string) => void;
};

export function AppointmentTimes({ result, busy, onChoose }: Props) {
  const [expanded, setExpanded] = useState(false);
  if (!result) return null;
  const { conflict, insufficientBreak, outside, alternatives, checkedThrough, endTime, bufferMin } =
    result;
  const neighbor = conflict ?? insufficientBreak;
  const warning = Boolean(neighbor || outside);
  const heading = (date: string) => formatRomanianDayHeading(date, todayIsoDate());
  return (
    <div className="tf-appt-availability" data-warning={warning ? 'true' : undefined}>
      <div role="status" aria-atomic="true">
        {warning && (
          <p className="tf-appt-warning">
            <Icon name="alertTriangle" className="tf-icon-sm" />
            <span>
              {neighbor ? (
                <>
                  <strong>{conflict ? 'Suprapunere' : 'Pauză sub ' + bufferMin + ' min'}</strong>
                  {' · '}
                  {heading(neighbor.effectiveDate)}, {neighbor.startTime}–{neighbor.endTime}.
                </>
              ) : null}
              {outside && (
                <>
                  {' '}
                  <strong>În afara programului</strong> · {heading(outside)}.
                </>
              )}{' '}
              Poți salva și așa.
            </span>
          </p>
        )}
      </div>
      {!warning && (
        <div className="tf-appt-end">
          <span>
            <Icon name="clock" className="tf-icon-sm" /> Până la {endTime}
          </span>
          <button
            type="button"
            aria-expanded={expanded}
            disabled={busy}
            onClick={() => setExpanded(!expanded)}
          >
            Ore libere <Icon name="chevronRight" className="tf-icon-sm" />
          </button>
        </div>
      )}
      {(warning || expanded) &&
        (alternatives.length ? (
          <div className="tf-appt-choices" role="group" aria-label="Ore libere">
            {alternatives.map((time) => (
              <button
                type="button"
                key={time}
                disabled={busy}
                onClick={() => {
                  onChoose(time);
                  setExpanded(false);
                }}
              >
                {time}
              </button>
            ))}
          </div>
        ) : (
          <p>Nu am găsit alte ore libere în programul de lucru.</p>
        ))}
      {checkedThrough && (
        <p>Seria a fost verificată până la {heading(checkedThrough).toLowerCase()}.</p>
      )}
    </div>
  );
}
