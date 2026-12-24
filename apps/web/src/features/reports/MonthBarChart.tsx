import { useLayoutEffect, useRef, useState } from 'react';
import { useChartWidth } from '../../lib/use-chart-width';
import { longMonthLabel, shortMonthLabel } from '../../lib/reports';

export interface BarSeries {
  key: string;
  label: string;
  /** CSS modifier, e.g. `cash` → `.tf-bar-cash`. */
  tone: string;
}

export interface MonthBarChartProps {
  title: string;
  subtitle?: string;
  series: readonly BarSeries[];
  months: readonly { yearMonth: string; values: Record<string, number> }[];
  format: (value: number) => string;
  emptyText: string;
}

const VIEW_H = 240;
/** WCAG 2.5.8: every month keeps at least a 24 px wide target. */
const MIN_SLOT = 24;
const PAD_RIGHT = 4;
const PAD_TOP = 16;
const PAD_BOTTOM = 32;
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** The smallest readable step that lets four gridlines reach above the highest month. */
function niceMax(value: number): number {
  const need = Math.max(1, value / 4);
  const magnitude = 10 ** Math.floor(Math.log10(need));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    const size = step * magnitude;
    if (size >= need && size % 1 === 0) return size * 4;
  }
  return Math.ceil(need) * 4;
}

export function MonthBarChart({
  title,
  subtitle,
  series,
  months,
  format,
  emptyText,
}: MonthBarChartProps) {
  const [active, setActive] = useState(months.length - 1);
  const [frame, frameWidth] = useChartWidth();
  const drawing = useRef<SVGSVGElement>(null);
  const totals = months.map((m) => series.reduce((sum, s) => sum + (m.values[s.key] ?? 0), 0));
  const peak = Math.max(0, ...totals);
  // Where twelve months do not fit, open on the latest one; older months are a swipe away.
  useLayoutEffect(() => {
    const scroller = drawing.current?.parentElement;
    if (scroller) scroller.scrollLeft = scroller.scrollWidth;
  }, [frameWidth, months.length, peak]);
  const current = months[active] ?? months[months.length - 1];
  const currentTotal = totals[active] ?? 0;

  if (peak === 0)
    return (
      <section className="tf-chart-card" aria-label={title}>
        <div className="tf-chart-header">
          <h2 className="tf-chart-title">{title}</h2>
        </div>
        <p className="muted">{emptyText}</p>
      </section>
    );

  const max = niceMax(peak);
  const ticks = [0, max / 4, max / 2, (3 * max) / 4, max];
  const tickLabels = ticks.map((tick) => (Number.isInteger(tick) ? String(tick) : tick.toFixed(1)));
  const padLeft = 8 + 6 * Math.max(...tickLabels.map((label) => label.length));
  const width = Math.max(frameWidth, padLeft + PAD_RIGHT + MIN_SLOT * months.length);
  const slot = (width - padLeft - PAD_RIGHT) / months.length;
  // Narrow charts name every other month, counting back from the latest one.
  const labelEvery = slot < 28 ? 2 : 1;
  const barW = r1(Math.min(30, slot * 0.62));
  const yFor = (v: number) => r1(PAD_TOP + PLOT_H - (v / max) * PLOT_H);
  const describe = (index: number) => {
    const month = months[index];
    if (!month) return '';
    const parts = series
      .filter((s) => series.length > 1 && (month.values[s.key] ?? 0) > 0)
      .map((s) => `${s.label} ${format(month.values[s.key] ?? 0)}`);
    return `${longMonthLabel(month.yearMonth)}: ${format(totals[index] ?? 0)}${
      parts.length ? ' (' + parts.join(', ') + ')' : ''
    }`;
  };

  return (
    <section className="tf-chart-card" aria-label={title}>
      <div className="tf-chart-header">
        <h2 className="tf-chart-title">{title}</h2>
        {subtitle && <span className="tf-chart-subtitle">{subtitle}</span>}
      </div>
      <div className="tf-chart-svg-wrap" ref={frame}>
        <svg
          ref={drawing}
          className="tf-chart-svg"
          width={width}
          height={VIEW_H}
          viewBox={`0 0 ${width} ${VIEW_H}`}
          role="group"
          aria-label={title}
        >
          {ticks.map((tick, index) => (
            <g key={tick}>
              <line
                className="tf-chart-grid"
                x1={padLeft}
                y1={yFor(tick)}
                x2={width - PAD_RIGHT}
                y2={yFor(tick)}
              />
              <text
                className="tf-chart-axis-label"
                x={padLeft - 6}
                y={yFor(tick) + 4}
                textAnchor="end"
              >
                {tickLabels[index]}
              </text>
            </g>
          ))}
          {months.map((month, index) => {
            const x = r1(padLeft + slot * index + (slot - barW) / 2);
            let base = 0;
            return (
              <g
                key={month.yearMonth}
                className={'tf-bar' + (index === active ? ' tf-bar-active' : '')}
                tabIndex={0}
                role="button"
                aria-label={describe(index)}
                aria-pressed={index === active}
                onMouseEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onClick={() => setActive(index)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActive(index);
                  }
                }}
              >
                <rect
                  className="tf-bar-hit"
                  x={r1(padLeft + slot * index)}
                  y={PAD_TOP}
                  width={r1(slot)}
                  height={PLOT_H}
                />
                {series.map((s) => {
                  const value = month.values[s.key] ?? 0;
                  if (value <= 0) return null;
                  const top = yFor(base + value);
                  const height = r1(yFor(base) - top);
                  base += value;
                  return (
                    <rect
                      key={s.key}
                      className={'tf-bar-segment tf-bar-' + s.tone}
                      x={x}
                      y={top}
                      width={barW}
                      height={Math.max(height, 1)}
                    />
                  );
                })}
                {(months.length - 1 - index) % labelEvery === 0 && (
                  <text
                    className="tf-chart-axis-label"
                    x={r1(x + barW / 2)}
                    y={VIEW_H - 10}
                    textAnchor="middle"
                  >
                    {shortMonthLabel(month.yearMonth)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {current && (
        <div className="tf-chart-tooltip" aria-live="polite">
          <strong>{longMonthLabel(current.yearMonth)}</strong>
          <span className="tabular-nums">{format(currentTotal)}</span>
          {series.length > 1 &&
            series.map((s) => (
              <span key={s.key} className="tf-bar-legend-item">
                <span className={'tf-bar-swatch tf-bar-' + s.tone} aria-hidden="true" />
                {s.label} <span className="tabular-nums">{format(current.values[s.key] ?? 0)}</span>
              </span>
            ))}
        </div>
      )}
    </section>
  );
}
