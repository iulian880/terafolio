import { useState } from 'react';
import { fmtCount, t } from '../../text/ro';
import { isoWeekdayIndex, formatRomanianDayHeading } from './calendar-utils';
import type { FreeDay } from './free-days';
import './calendar.css';

/** The first free day, or the one that was opened. */
export function useOpenDay(days: readonly FreeDay[]) {
  const [selected, select] = useState<string>();
  const current =
    days.find((day) => day.date === selected && day.slots.length) ??
    days.find((day) => day.slots.length);
  return { current, select };
}

/** A week of free times. `chosen` is left out when a tap picks one time and closes. */
export function SlotPicker({
  days,
  today,
  open: { current, select },
  pause,
  chosen,
  isDisabled,
  onPick,
}: {
  days: readonly FreeDay[];
  today: string;
  open: ReturnType<typeof useOpenDay>;
  pause: number;
  /** `YYYY-MM-DDTHH:MM` */
  chosen?: readonly string[] | undefined;
  isDisabled: (isChosen: boolean) => boolean;
  onPick: (date: string, time: string) => void;
}) {
  if (!days.length) return null;
  return (
    <div>
      <div className="tf-free-days" role="group" aria-label="Următoarele 7 zile">
        {days.map(({ date, hours, slots }) => {
          const label = formatRomanianDayHeading(date, today);
          const count = chosen?.filter((value) => value.startsWith(date)).length ?? 0;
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
              className="tf-free-day-label"
              title={name}
              aria-label={name}
              disabled={!slots.length}
              aria-pressed={current?.date === date}
              data-chosen={count || undefined}
              onClick={() => select(date)}
            >
              <span>{t.calendar.weekdaysShort[isoWeekdayIndex(date)]}</span>
              <strong>{Number(date.slice(8))}</strong>
            </button>
          );
        })}
      </div>
      {current ? (
        <>
          <p className="tf-free-heading" aria-live="polite">
            <strong>{formatRomanianDayHeading(current.date, today)}</strong>
            {pause > 0 && <span className="muted">Pauză de {pause} min</span>}
          </p>
          <div
            className="tf-free-slots"
            role="group"
            aria-label={formatRomanianDayHeading(current.date, today)}
          >
            {current.slots.map((time) => {
              const on = chosen?.includes(current.date + 'T' + time);
              return (
                <button
                  type="button"
                  key={current.date + time}
                  aria-pressed={on}
                  disabled={isDisabled(!!on)}
                  onClick={() => onPick(current.date, time)}
                >
                  {time}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <p className="tf-free-heading" role="status">
          Nu există intervale libere în aceste 7 zile.
        </p>
      )}
    </div>
  );
}
