import type { ReactNode } from 'react';

export type DayPart = 'dawn' | 'day' | 'dusk' | 'night';

export function dayPart(at: string): DayPart {
  const hour = Number(at.slice(0, 2));
  if (hour >= 5 && hour < 9) return 'dawn';
  if (hour >= 9 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'dusk';
  return 'night';
}

const lights = { dawn: [326, 118], day: [328, 48], dusk: [330, 130], night: [330, 48] } as const;
const stars = [
  [214, 28],
  [246, 60],
  [282, 22],
  [366, 26],
  [356, 92],
] as const;

/** The hills outside the practice; the light follows the hour of the day. */
export function DayScene({ part, children }: { part: DayPart; children: ReactNode }) {
  const [x, y] = lights[part];
  return (
    <div className="day-scene" data-part={part}>
      <svg
        className="sky"
        viewBox="0 0 390 210"
        preserveAspectRatio="xMaxYMin meet"
        aria-hidden="true"
      >
        {part === 'night' &&
          stars.map(([cx, cy]) => <circle key={cx} className="star" cx={cx} cy={cy} r="1.3" />)}
        <circle className="light" cx={x} cy={y} r="19" />
      </svg>
      <svg className="hills" viewBox="0 110 390 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="hill-far" d="M0 172C70 150 130 168 200 150S330 116 390 138V210H0Z" />
        <path className="hill-mid" d="M0 184C90 170 150 190 230 172S340 154 390 166V210H0Z" />
        <path className="hill-near" d="M0 200C80 186 190 204 270 192S360 184 390 188V210H0Z" />
      </svg>
      {children}
    </div>
  );
}
