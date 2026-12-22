import type { ReactNode } from 'react';
import { selectProfile, useEntities } from '../../local/entities';
import { SceneArt, type DayPart } from './SceneArt';

export function dayPart(at: string): DayPart {
  const hour = Number(at.slice(0, 2));
  if (hour >= 5 && hour < 9) return 'dawn';
  if (hour >= 9 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'dusk';
  return 'night';
}

/** The view from the practice; the light follows the hour, the land follows the theme. */
export function DayScene({ part, children }: { part: DayPart; children: ReactNode }) {
  const palette = useEntities((state) => selectProfile(state).palette);
  return (
    <div className="day-scene" data-part={part}>
      <SceneArt palette={palette} part={part} />
      {children}
    </div>
  );
}
