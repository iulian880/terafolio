import { useId } from 'react';
import { DEFAULT_PALETTE, type Palette } from '@terafolio/shared';
import { CYPRESSES, LAND, PINES, SNOW } from './landforms';
import './scene.css';

export type DayPart = 'dawn' | 'day' | 'dusk' | 'night';

/** Each theme looks out over its own country. */
const country: Record<Palette, keyof typeof LAND> = {
  forest: 'hills',
  sage: 'hills',
  lavender: 'hills',
  rose: 'hills',
  ocean: 'sea',
  sunset: 'sea',
  plum: 'peaks',
  graphite: 'peaks',
  aurora: 'peaks',
  midnight: 'peaks',
  peach: 'dunes',
  amber: 'dunes',
};
const stars = [
  [150, 30, 1.2],
  [186, 74, 0.9],
  [214, 28, 1.5],
  [246, 60, 1],
  [272, 18, 1.3],
  [296, 96, 0.9],
  [358, 26, 1.4],
  [372, 84, 1.1],
  [342, 118, 0.9],
  [118, 58, 0.8],
] as const;

/** Decorative only: sky, light and land in the colors of the nearest palette. */
export function SceneArt({
  palette = DEFAULT_PALETTE,
  part,
}: {
  palette?: Palette;
  part: DayPart;
}) {
  const glow = useId();
  const land = country[palette];
  const low = part === 'dawn' || part === 'dusk';
  const [far, mid, near] = LAND[land];
  return (
    <span className="scene-art" data-part={part} data-land={land} aria-hidden="true">
      <svg className="scene-sky" viewBox="0 0 390 210" preserveAspectRatio="xMaxYMin meet">
        <radialGradient id={glow}>
          <stop offset="0" className="glow-heart" />
          <stop offset="0.34" className="glow-mid" />
          <stop offset="1" className="glow-edge" />
        </radialGradient>
        <circle cx="318" cy={low ? 112 : 62} r="190" fill={'url(#' + glow + ')'} />
        <g className="scene-stars">
          {stars.map(([cx, cy, r]) => (
            <circle key={cx} cx={cx} cy={cy} r={r} />
          ))}
        </g>
        {palette === 'aurora' && (
          <g className="scene-ribbons">
            <path d="M60 128C120 60 170 138 236 78S352 40 420 74V34C344 4 300 46 232 40S116 26 60 92Z" />
            <path d="M130 150C190 96 244 150 300 104S392 88 420 104V80C380 62 336 80 294 76S180 84 130 128Z" />
          </g>
        )}
        <circle className="scene-light" cx="318" cy={low ? 112 : 62} r={low ? 27 : 20} />
        {(part === 'day' || part === 'dawn') && land !== 'peaks' && (
          <path
            className="scene-birds"
            d="M212 70q6-6 10 0q5-6 11-1M240 86q5-5 8 0q4-5 9-1M228 50q4-4 7 0q4-4 7 0"
          />
        )}
      </svg>
      <svg className="scene-land" viewBox="0 0 1600 160" preserveAspectRatio="xMaxYMax slice">
        <g className="scene-far">
          <path d={far} />
          {land === 'peaks' && <path className="scene-snow" d={SNOW[0]} />}
          {land === 'sea' && (
            <path
              className="scene-glint"
              d="M1500 66h74M1512 74h52M1494 83h86M1518 92h40M1504 102h66"
            />
          )}
        </g>
        <g className="scene-mid">
          <path d={mid} />
          {land === 'peaks' && <path className="scene-snow" d={SNOW[1]} />}
        </g>
        <g className="scene-near">
          {palette === 'forest' && <path d={PINES} />}
          {palette === 'sage' && <path d={CYPRESSES} />}
          <path d={near} />
        </g>
      </svg>
    </span>
  );
}
