import { useState } from 'react';
import { CalendarPreferencesSchema, LocalTimeSchema, PROFILE_ID } from '@terafolio/shared';
import { selectProfile, useEntities } from '../../local/entities';
import { vault } from '../../local/vault';
import { t } from '../../text/ro';
import { Button, Sheet, TextField, toast } from '../../ui';
import { DEFAULT_CALENDAR } from './availability';

export function WorkingHours({ close }: { close: () => void }) {
  const [epoch] = useState(vault.epoch);
  const [initial] = useState(
    () => selectProfile(useEntities.getState()).calendar ?? DEFAULT_CALENDAR,
  );
  const [days, setDays] = useState(() =>
    initial.days.map((hours) => ({
      enabled: Boolean(hours),
      start: hours?.start ?? '08:00',
      end: hours?.end ?? '20:00',
    })),
  );
  const [pause, setPause] = useState(String(initial.bufferMin));
  const bufferMin = /^\d+$/.test(pause) ? Number(pause) : NaN;
  const invalidPause = !Number.isInteger(bufferMin) || bufferMin > 120;
  const result = CalendarPreferencesSchema.safeParse({
    days: days.map(({ enabled, start, end }) => (enabled ? { start, end } : null)),
    bufferMin,
  });
  function change(index: number, patch: Partial<(typeof days)[number]>) {
    setDays((previous) => previous.map((day, i) => (i === index ? { ...day, ...patch } : day)));
  }
  function save() {
    if (!result.success || !vault.isUnlocked() || vault.epoch !== epoch) return;
    const saved = selectProfile(useEntities.getState()).calendar ?? DEFAULT_CALENDAR;
    if (JSON.stringify(saved) !== JSON.stringify(initial)) {
      toast('Programul s-a schimbat pe alt dispozitiv. Redeschide programul de lucru.', {
        tone: 'warning',
      });
      close();
      return;
    }
    useEntities.getState().put('profile', PROFILE_ID, { calendar: result.data });
    close();
    toast('Programul de lucru a fost salvat.', { tone: 'success' });
  }
  return (
    <Sheet
      isOpen
      title="Program de lucru"
      onOpenChange={close}
      footer={
        <>
          <Button onPress={close}>{t.common.cancel}</Button>
          <Button variant="primary" isDisabled={!result.success} onPress={save}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <div className="tf-schedule">
        <p className="muted">
          Orele libere țin cont de programul tău, în ora României. Poți programa și în afara lui.
        </p>
        <div className="tf-work-week">
          {days.map(({ enabled, start, end }, i) => {
            const label = t.calendar.weekdays[i];
            const invalid =
              enabled &&
              (!LocalTimeSchema.safeParse(start).success ||
                !LocalTimeSchema.safeParse(end).success ||
                start >= end);
            return (
              <div key={label} className="tf-work-day">
                <label>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => change(i, { enabled: e.target.checked })}
                  />
                  {label}
                </label>
                {enabled ? (
                  <>
                    <input
                      type="time"
                      className="tf-input"
                      aria-label={label + ' · Început'}
                      aria-invalid={invalid}
                      value={start}
                      onChange={(e) => change(i, { start: e.target.value })}
                    />
                    <input
                      type="time"
                      className="tf-input"
                      aria-label={label + ' · Sfârșit'}
                      aria-invalid={invalid}
                      value={end}
                      onChange={(e) => change(i, { end: e.target.value })}
                    />
                  </>
                ) : (
                  <span className="muted">Zi liberă</span>
                )}
                {invalid && (
                  <span role="alert">Ora de sfârșit trebuie să fie după ora de început.</span>
                )}
              </div>
            );
          })}
        </div>
        <TextField
          type="number"
          inputMode="numeric"
          label="Pauză între programări (minute)"
          value={pause}
          onChange={setPause}
          description="Lasă 0 dacă accepți programări consecutive."
          errorMessage={invalidPause ? 'Alege între 0 și 120 de minute.' : undefined}
        />
      </div>
    </Sheet>
  );
}
