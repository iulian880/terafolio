import { useEffect, useLayoutEffect, useState } from 'react';
import { PROFILE_ID, type ProfileData } from '@terafolio/shared';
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
      className="tf-field-mono"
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
      <div className="field-pair tf-session-defaults">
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
      <PracticeLogoField />
      <details className="disclosure protocol-template">
        <summary>
          <Icon name="fileText" />
          Șablon pentru protocoale
          <Icon name="chevronRight" />
        </summary>
        <div>
          <p>
            Repere sau subtitluri pe care le aplici dintr-o atingere în câmpurile goale ale unui
            protocol. Fără date despre pacienți.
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
      <div className="rows">
        <Link to="/setari/acord">
          <Icon name="edit" />
          {s.agreementTitle}
          <Icon name="chevronRight" />
        </Link>
      </div>
      {owner && (
        <nav className="rows preferences-owner" aria-label="Administrare">
          <Link to="/setari/statistici">
            <Icon name="barChart" />
            Statistici Terafolio
            <Icon name="chevronRight" />
          </Link>
          <Link to="/setari/conturi-online">
            <Icon name="user" />
            Conturi online
            <Icon name="chevronRight" />
          </Link>
        </nav>
      )}
    </section>
  );
}
