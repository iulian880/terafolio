import {
  DEFAULT_DESIGN,
  DEFAULT_PALETTE,
  DESIGNS,
  PALETTES,
  THEME_MODES,
  type Design,
  type ProfileData,
} from '@dc/shared';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import '../library/shelf.css';
import './appearance-settings.css';

const s = t.settings;
const modes = { system: s.themeSystem, light: s.themeLight, dark: s.themeDark };

// Use the same cover and tab as the library, without mounting any patient data or gestures.
function DesignSample({ design }: { design: Design }) {
  return (
    <span className="dc-shelf dc-style-sample" data-preview={design} aria-hidden="true">
      <span className="dc-binder" data-cloth="1">
        <span className="dc-binder-tab" />
        <span className="dc-binder-code">AM</span>
        <span className="dc-sample-line" />
      </span>
    </span>
  );
}

type Appearance = Pick<ProfileData, 'theme' | 'design' | 'palette'>;
export function AppearanceSettings({
  profile,
  update,
}: {
  profile: Appearance;
  update: (patch: Partial<Appearance>) => void;
}) {
  const { theme, palette = DEFAULT_PALETTE, design = DEFAULT_DESIGN } = profile;
  const initial = palette === DEFAULT_PALETTE && design === DEFAULT_DESIGN;
  return (
    <section className="dc-appearance" aria-labelledby="appearance-heading">
      <header>
        <h3 id="appearance-heading">{s.appearance}</h3>
        <button
          type="button"
          title={s.resetLook}
          disabled={initial}
          onClick={() => update({ palette: DEFAULT_PALETTE, design: DEFAULT_DESIGN })}
        >
          <Icon name="refresh" className="dc-icon-sm" />
          {s.defaultLook}
        </button>
      </header>
      <fieldset>
        <legend className="sr-only">{s.themeLabel}</legend>
        <div className="dc-mode-options">
          {THEME_MODES.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="theme"
                checked={theme === value}
                onChange={() => update({ theme: value })}
              />
              {modes[value]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{s.paletteLabel}</legend>
        <div className="dc-palette-options">
          {PALETTES.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="palette"
                checked={palette === value}
                onChange={() => update({ palette: value })}
              />
              <span className="dc-swatch" data-swatch={value} aria-hidden="true">
                {palette === value && <Icon name="check" />}
              </span>
              {s.palettes[value]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{s.designLabel}</legend>
        <div className="dc-design-options">
          {DESIGNS.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="design"
                aria-describedby={'design-' + value}
                checked={design === value}
                onChange={() => update({ design: value })}
              />
              <DesignSample design={value} />
              <span className="dc-design-name">{s.designs[value]}</span>
              {design === value && (
                <span className="dc-style-tick" aria-hidden="true">
                  <Icon name="check" className="dc-icon-sm" />
                </span>
              )}
            </label>
          ))}
        </div>
        {DESIGNS.map((value) => (
          <span key={value} id={'design-' + value} className="sr-only">
            {s.designDescriptions[value]}
          </span>
        ))}
      </fieldset>
    </section>
  );
}
