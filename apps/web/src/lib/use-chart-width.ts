import { useCallback, useState } from 'react';

/**
 * Width of a chart frame in CSS pixels. Charts draw at this width, so one SVG unit is one pixel
 * and the axis text keeps its size on a phone instead of shrinking with the drawing.
 */
export function useChartWidth(fallback = 640) {
  const [width, setWidth] = useState(fallback);
  const ref = useCallback((frame: HTMLElement | null) => {
    if (!frame || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (frame.clientWidth > 0) setWidth(frame.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
