import { useEffect, useLayoutEffect, useState } from 'react';
import { PROFILE_ID, AUTO_LOCK_MINUTES, type ProfileData } from '@dc/shared';
import { useEntities, selectProfile } from '../../local/entities';
import { localDb } from '../../local/db';
import { vault } from '../../local/vault';
import { applyTheme } from '../../theme/apply-theme';
import { AutoGrowTextarea, TextField, Icon } from '../../ui';
import { accpiAnswers } from '../protocol/accpi';
import { t } from '../../text/ro';
import { useMediaQuery } from '../../shell/useMediaQuery';
import { useSaveStatus } from '../../local/save-queue';
import { PracticeLogoField } from './PracticeLogoField';
import { AppearanceSettings } from './AppearanceSettings';
import { DensitySettings, InstallApp } from './DeviceAppearance';
import { QuickFeedback } from '../analytics/QuickFeedback';
import { DeviceUnlockSettings } from '../auth/DeviceUnlockSettings';
import { Link } from 'react-router';
import { useSession } from '../auth/auth-state';
const s = t.settings;
function update(patch: Partial<ProfileData>) {
  useEntities.getState().put('profile', PROFILE_ID, patch);
}
function NumberField({
  label,
  min,
  max,
  value,
  change,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  change: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const invalid =
    draft !== undefined && (!/^\d+$/.test(draft) || Number(draft) < min || Number(draft) > max);
  return (
    <TextField
      label={label}
      className="dc-field-mono"
      inputMode="numeric"
      value={draft ?? String(value)}
      onChange={(v) => {
        setDraft(v);
        if (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max) change(Number(v));
      }}
      onBlur={() => {
        if (!invalid) setDraft(undefined);
      }}
      errorMessage={invalid ? t.preferences.numberRange(min, max) : undefined}
    />
  );
}
export function usePreferences() {
  const theme = useEntities((state) => selectProfile(state).theme);
  const palette = useEntities((state) => selectProfile(state).palette);
  const design = useEntities((state) => selectProfile(state).design);
  const density = useEntities((state) => selectProfile(state).density ?? 'comfortable');
  useLayoutEffect(() => {
    document.documentElement.dataset.density = density;
    return () => {
      delete document.documentElement.dataset.density;
    };
  }, [density]);
  const minutes = useEntities((state) => selectProfile(state).autoLockMin);
  const dark = useMediaQuery('(prefers-color-scheme: dark)');
  useLayoutEffect(() => applyTheme(theme, palette, design, dark), [theme, palette, design, dark]);
  useEffect(() => {
    const user = vault.userId;
    if (!user) return;
    void localDb
      .transaction('rw', localDb.meta, async () => {
        if ((await localDb.meta.get('userId'))?.value === user)
          await localDb.meta.put({ key: 'autoLockMin', value: minutes });
      })
      .catch(() => useSaveStatus.setState({ state: 'error', message: t.sync.failedSave }));
  }, [minutes]);
}
export function ProfileScreen() {
  const p = useEntities(selectProfile);
  const owner = useSession((s) => s.me?.canViewAnalytics);
  return (
    <section className="preferences">
      {owner && (
        <div className="actions">
          <Link className="dc-btn dc-btn-secondary" to="/setari/statistici">
            Statistici Terafolio
          </Link>
          <Link className="dc-btn dc-btn-secondary" to="/setari/conturi-online">
            Conturi online
          </Link>
        </div>
      )}
      <div className="field-pair">
        <TextField
          label={s.therapistName}
          autoComplete="off"
          maxLength={120}
          value={p.therapistName}
          onChange={(therapistName) => update({ therapistName })}
        />
        <TextField
          label={s.practiceName}
          autoComplete="off"
          maxLength={120}
          value={p.practiceName}
          onChange={(practiceName) => update({ practiceName })}
        />
      </div>
      <div className="field-pair dc-session-defaults">
        <NumberField
          label={s.defaultDurationLabel}
          value={p.defaultDurationMin}
          min={10}
          max={240}
          change={(defaultDurationMin) => update({ defaultDurationMin })}
        />
        <NumberField
          label={s.defaultFeeLabel}
          value={p.defaultFee}
          min={0}
          max={100000}
          change={(defaultFee) => update({ defaultFee })}
        />
      </div>
      <AppearanceSettings profile={p} update={update} />
      <DensitySettings density={p.density} change={(density) => update({ density })} />
      <details className="session-brief">
        <summary>
          <Icon name="fileText" />
          Șablon pentru protocoale
          <Icon name="chevronRight" />
        </summary>
        <div>
          <p>
            Adaugă repere sau subtitluri reutilizabile, fără date despre pacienți. Poți aplica
            șablonul în câmpurile goale ale unui protocol în lucru.
          </p>
          {accpiAnswers.map(({ field }) => (
            <AutoGrowTextarea
              key={field}
              label={t.protocol.questions[field]}
              rows={2}
              maxLength={2000}
              value={p.protocolTemplate?.[field] ?? ''}
              onChange={(value) =>
                update({
                  protocolTemplate: {
                    q1: '',
                    q2: '',
                    q3: '',
                    q4: '',
                    q5: '',
                    ...selectProfile(useEntities.getState()).protocolTemplate,
                    [field]: value,
                  },
                })
              }
            />
          ))}
        </div>
      </details>
      <PracticeLogoField />
      <fieldset>
        <legend>{s.autoLockLabel}</legend>
        <div className="choices">
          {AUTO_LOCK_MINUTES.map((m) => (
            <label key={m}>
              <input
                type="radio"
                name="lock"
                checked={p.autoLockMin === m}
                onChange={() => update({ autoLockMin: m })}
              />
              {s.autoLockMinutes(m)}
            </label>
          ))}
        </div>
      </fieldset>
      <DeviceUnlockSettings />
      <InstallApp />
      <QuickFeedback />
      <nav className="support-links" aria-label="Resurse">
        <a
          href={
            'mailto:' +
            t.contact.email +
            '?subject=' +
            encodeURIComponent('Feedback Terafolio Beta') +
            '&body=' +
            encodeURIComponent('Descrie ce ar putea fi îmbunătățit, fără date despre pacienți.\n\n')
          }
        >
          Trimite feedback
        </a>
        <a target="_blank" rel="noopener noreferrer" href="/ghid/ajutor">
          Ajutor
        </a>
        <a target="_blank" rel="noopener noreferrer" href="/ghid/noutati">
          Noutăți
        </a>
        <a target="_blank" rel="noopener noreferrer" href="/ghid/stare-serviciu">
          Starea serviciului
        </a>
      </nav>
    </section>
  );
}
