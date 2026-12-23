import { useState } from 'react';
import { selectProfile, useEntities } from '../../local/entities';
import { Icon, TextField } from '../../ui';
import { calendarNow } from '../calendar/availability';
import { useFreeDays } from '../calendar/free-days';
import { SlotPicker, useOpenDay } from '../calendar/SlotPicker';
import { visitLabel } from './labels';
import { MAX_TIMES, type OfferedTime } from './model';

export interface Offer {
  duration: string;
  slots: OfferedTime[];
}
const value = ({ date, time }: OfferedTime) => date + 'T' + time;
export const inOrder = (slots: readonly OfferedTime[]) =>
  [...slots].sort((a, b) => value(a).localeCompare(value(b)));

/** Free times from the calendar. The patient sees only the ones chosen here. */
export function OfferTimes({
  offer,
  disabled,
  onChange,
}: {
  offer: Offer;
  disabled: boolean;
  onChange: (offer: Offer) => void;
}) {
  const [from, setFrom] = useState(() => calendarNow().day);
  const { duration, slots } = offer;
  const { days, today, unchecked, validDate, validDuration } = useFreeDays(from, duration);
  const open = useOpenDay(days);
  const pause = useEntities((state) => selectProfile(state).calendar?.bufferMin ?? 0);
  const remove = (slot: OfferedTime) =>
    onChange({ duration, slots: slots.filter((other) => value(other) !== value(slot)) });
  return (
    <div className="portal-offer">
      <div className="portal-offer-fields">
        <TextField
          type="date"
          label="Începând cu"
          value={from}
          onChange={setFrom}
          errorMessage={validDate ? undefined : 'Alege ziua de azi sau o dată viitoare.'}
        />
        <TextField
          type="number"
          label="Durata (min)"
          inputMode="numeric"
          value={duration}
          // Other times are free for another duration.
          onChange={(next) => onChange({ duration: next, slots: [] })}
          errorMessage={validDuration ? undefined : 'Între 10 și 240 de minute.'}
        />
      </div>
      {unchecked && (
        <p role="alert">
          Calendarul conectat nu a fost verificat de curând pentru aceste zile. Sincronizează-l
          înainte de a propune ore.
        </p>
      )}
      <SlotPicker
        days={days}
        today={today}
        open={open}
        pause={pause}
        chosen={slots.map(value)}
        isDisabled={(chosen) => disabled || (!chosen && (unchecked || slots.length >= MAX_TIMES))}
        onPick={(date, time) => {
          const slot = { date, time };
          if (slots.some((other) => value(other) === value(slot))) remove(slot);
          else onChange({ duration, slots: inOrder([...slots, slot]) });
        }}
      />
      {slots.length > 0 && (
        <ul className="portal-offered" aria-label="Ore propuse">
          {slots.map((slot) => (
            <li key={value(slot)}>
              <span>{visitLabel(slot.date, slot.time)}</span>
              <button
                type="button"
                disabled={disabled}
                aria-label={'Scoate ' + visitLabel(slot.date, slot.time)}
                onClick={() => remove(slot)}
              >
                <Icon name="x" className="dc-icon-sm" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <small>
        {slots.length} din {MAX_TIMES} ore. Orele nu se rezervă: pacientul alege una, iar tu decizi
        dacă o programezi.
      </small>
    </div>
  );
}
