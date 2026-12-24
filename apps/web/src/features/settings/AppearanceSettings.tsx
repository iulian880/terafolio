import {
  DEFAULT_DESIGN,
  DEFAULT_PALETTE,
  DESIGNS,
  PALETTES,
  PROFILE_ID,
  THEME_MODES,
  type Design,
  type Palette,
  type ProfileData,
} from '@terafolio/shared';
import { useState, type ChangeEvent } from 'react';
import { flushSync } from 'react-dom';
import { selectProfile, useEntities } from '../../local/entities';
import { t } from '../../text/ro';
import { Icon, type IconName } from '../../ui';
import { ripple } from '../../ui/motion';
import { SceneArt, type DayPart } from '../today/SceneArt';
import '../library/shelf.css';
import './appearance-settings.css';

const s = t.settings;
const modes: Record<(typeof THEME_MODES)[number], [string, IconName]> = {
  system: [s.themeSystem, 'halfSun'],
  light: [s.themeLight, 'sun'],
  dark: [s.themeDark, 'moon'],
};
const densities = {
  comfortable: [s.densityComfortable, 'grid'],
  compact: [s.densityCompact, 'list'],
} as const;
/** Every tile shows its theme at the hour that suits it best. */
const hour: Partial<Record<Palette, DayPart>> = {
  sunset: 'dusk',
  rose: 'dawn',
  aurora: 'night',
  midnight: 'night',
};

// Use the same cover and tab as the library, without mounting any patient data or gestures.
function DesignSample({ design }: { design: Design }) {
  return (
    <span className="tf-shelf tf-style-sample" data-preview={design} aria-hidden="true">
      <span className="tf-binder" data-cloth="1">
        <span className="tf-binder-tab" />
        <span className="tf-binder-code">AM</span>
        <span className="tf-sample-line" />
      </span>
    </span>
  );
}

type Appearance = Pick<ProfileData, 'theme' | 'design' | 'palette' | 'density'>;
function save(patch: Partial<Appearance>) {
  useEntities.getState().put('profile', PROFILE_ID, patch);
}

export function AppearanceSettings() {
  const saved = useEntities(selectProfile);
  // The option is ticked at once. The new look then spreads from it over the whole app.
  const [touched, setTouched] = useState<Partial<Appearance>>({});
  const choose = (patch: Partial<Appearance>) => (event: ChangeEvent<HTMLInputElement>) => {
    flushSync(() => setTouched(patch));
    ripple(event.currentTarget.closest('label') ?? event.currentTarget, () => {
      save(patch);
      setTouched({});
    });
  };
  const profile = { ...saved, ...touched };
  const { theme, density = 'comfortable' } = profile;
  const { palette = DEFAULT_PALETTE, design = DEFAULT_DESIGN } = profile;
  const initial = palette === DEFAULT_PALETTE && design === DEFAULT_DESIGN;
  return (
    <div className="tf-appearance">
      <fieldset>
        <legend className="sr-only">{s.themeLabel}</legend>
        <div className="segments" data-glide="mode">
          {THEME_MODES.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="theme"
                checked={theme === value}
                onChange={choose({ theme: value })}
              />
              <Icon name={modes[value][1]} />
              {modes[value][0]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{s.paletteLabel}</legend>
        <div className="theme-gallery">
          {PALETTES.map((value) => (
            <label key={value} className="theme-tile" data-swatch={value}>
              <input
                type="radio"
                name="palette"
                checked={palette === value}
                onChange={choose({ palette: value })}
              />
              <span className="theme-view">
                <SceneArt palette={value} part={hour[value] ?? 'day'} />
                <span className="theme-tick" aria-hidden="true">
                  <Icon name="check" />
                </span>
              </span>
              <span className="theme-name">{s.palettes[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{s.designLabel}</legend>
        <div className="tf-design-options">
          {DESIGNS.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="design"
                aria-describedby={'design-' + value}
                checked={design === value}
                onChange={choose({ design: value })}
              />
              <DesignSample design={value} />
              <span className="tf-design-name">{s.designs[value]}</span>
            </label>
          ))}
        </div>
        {DESIGNS.map((value) => (
          <span key={value} id={'design-' + value} className="sr-only">
            {s.designDescriptions[value]}
          </span>
        ))}
      </fieldset>
      <fieldset>
        <legend>{s.densityLabel}</legend>
        <div className="segments" data-glide="density">
          {(['comfortable', 'compact'] as const).map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="density"
                checked={density === value}
                onChange={() => save({ density: value })}
              />
              <Icon name={densities[value][1]} />
              {densities[value][0]}
            </label>
          ))}
        </div>
      </fieldset>
      {!initial && (
        <button
          type="button"
          className="tf-look-reset"
          onClick={(event) =>
            ripple(event.currentTarget, () =>
              save({ palette: DEFAULT_PALETTE, design: DEFAULT_DESIGN }),
            )
          }
        >
          <Icon name="refresh" className="tf-icon-sm" />
          {s.resetLook}
        </button>
      )}
    </div>
  );
}
