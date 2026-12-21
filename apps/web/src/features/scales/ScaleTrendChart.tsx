import { useMemo, useState } from 'react';
import { hasPhq9RiskSignal, scaleSeverity, type ScaleKind, type ScaleSeverity } from '@dc/shared';
import { useChartWidth } from '../../lib/use-chart-width';
import type { ScaleRecord } from '../../local/entities';
import { t } from '../../text/ro';
import { Icon } from '../../ui';
import './scales.css';

export type ScaleResultRecord = ScaleRecord;

export const SCALE_SHORT_LABELS: Record<ScaleKind, string> = {
  phq9: 'PHQ-9',
  gad7: 'GAD-7',
  stres10: 'Stres 1–10',
};

export const SCALE_MAX_SCORE: Record<ScaleKind, number> = {
  phq9: 27,
  gad7: 21,
  stres10: 10,
};

const SEVERITY_LABELS: Record<ScaleSeverity, string> = {
  minima: t.scales.severity.minimal,
  usoara: t.scales.severity.mild,
  moderata: t.scales.severity.moderate,
  moderat_severa: t.scales.severity.moderately_severe,
  severa: t.scales.severity.severe,
};

export function formatSeverityLabel(severity: ScaleSeverity): string {
  return SEVERITY_LABELS[severity];
}

export function displayIsoDate(iso: string): string {
  return iso.split('-').reverse().join('.');
}

function shortDateLabel(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}`;
}

interface ScaleChartConfig {
  min: number;
  max: number;
  yTicks: readonly number[];
  thresholds: readonly number[];
}

const CHART_CONFIG: Record<ScaleKind, ScaleChartConfig> = {
  phq9: {
    min: 0,
    max: 27,
    yTicks: [0, 5, 10, 15, 20, 27],
    thresholds: [5, 10, 15, 20],
  },
  gad7: {
    min: 0,
    max: 21,
    yTicks: [0, 5, 10, 15, 21],
    thresholds: [5, 10, 15],
  },
  stres10: {
    min: 1,
    max: 10,
    yTicks: [1, 4, 7, 10],
    thresholds: [],
  },
};

const VIEW_H = 240;
const PAD_LEFT = 34;
// Include the transparent hit area and focus ring even at the last or highest point.
const PAD_RIGHT = 30;
const PAD_TOP = 30;
const PAD_BOTTOM = 36;
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM;

export interface ScaleTrendChartProps {
  scale: ScaleKind;
  results: readonly ScaleResultRecord[];
}

export function ScaleTrendChart({ scale, results }: ScaleTrendChartProps) {
  const points = useMemo(() => {
    const filtered = results.filter((r) => r.data.scale === scale);
    return [...filtered].sort(
      (a, b) =>
        a.data.date.localeCompare(b.data.date) ||
        a.createdAt - b.createdAt ||
        a.id.localeCompare(b.id),
    );
  }, [results, scale]);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [frame, width] = useChartWidth();
  const plotW = width - PAD_LEFT - PAD_RIGHT;

  if (points.length === 0) return null;

  const cfg = CHART_CONFIG[scale];
  const maxScore = SCALE_MAX_SCORE[scale];
  const span = cfg.max - cfg.min;

  const yFor = (val: number) => Math.round((PAD_TOP + ((cfg.max - val) / span) * PLOT_H) * 10) / 10;

  const xFor = (index: number) => {
    if (points.length === 1) return Math.round((PAD_LEFT + plotW / 2) * 10) / 10;
    return Math.round((PAD_LEFT + (index / (points.length - 1)) * plotW) * 10) / 10;
  };

  const coords = points.map((record, index) => {
    const x = xFor(index);
    const y = yFor(record.data.score);
    const sev = scaleSeverity(scale, record.data.score);
    const risk = hasPhq9RiskSignal(record.data);
    return { record, x, y, sev, risk };
  });

  const pathD =
    coords.length >= 2
      ? coords.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ')
      : '';

  const hitRadius = Math.min(22, Math.max(12, plotW / Math.max(1, coords.length - 1) / 2));

  // Choose up to 5 evenly spaced x-axis labels so they never crowd on mobile
  const xLabelIndices = new Set<number>();
  if (coords.length <= 5) {
    for (let i = 0; i < coords.length; i++) xLabelIndices.add(i);
  } else {
    xLabelIndices.add(0);
    xLabelIndices.add(coords.length - 1);
    const step = (coords.length - 1) / 4;
    for (let k = 1; k < 4; k++) {
      xLabelIndices.add(Math.round(k * step));
    }
  }

  const activePoint = coords.find((pt) => pt.record.id === activeId) ?? coords[coords.length - 1];
  if (!activePoint) return null;

  const chartLabel = `Evoluție ${SCALE_SHORT_LABELS[scale]} (${points.length} ${
    points.length === 1 ? 'evaluare' : 'evaluări'
  })`;

  return (
    <section className="dc-chart-card" aria-label={chartLabel}>
      <div className="dc-chart-header">
        <h3 className="dc-chart-title">
          {t.scales.chart.title} — {SCALE_SHORT_LABELS[scale]}
        </h3>
        <span className="dc-chart-subtitle">
          {points.length} {points.length === 1 ? 'evaluare' : 'evaluări'}
        </span>
      </div>

      <div className="dc-chart-svg-wrap" ref={frame}>
        <svg
          className="dc-chart-svg"
          width={width}
          height={VIEW_H}
          viewBox={`0 0 ${width} ${VIEW_H}`}
          role="group"
          aria-label={chartLabel}
        >
          {cfg.yTicks.map((tick) => {
            const y = yFor(tick);
            const isThreshold = cfg.thresholds.includes(tick);
            return (
              <g key={tick}>
                <line
                  className={isThreshold ? 'dc-chart-threshold' : 'dc-chart-grid'}
                  x1={PAD_LEFT}
                  y1={y}
                  x2={width - PAD_RIGHT}
                  y2={y}
                />
                <text className="dc-chart-axis-label" x={PAD_LEFT - 8} y={y + 4} textAnchor="end">
                  {tick}
                </text>
              </g>
            );
          })}

          {coords.map((pt, index) =>
            xLabelIndices.has(index) ? (
              <text
                key={`x-${pt.record.id}`}
                className="dc-chart-axis-label"
                x={pt.x}
                y={VIEW_H - 10}
                textAnchor="middle"
              >
                {shortDateLabel(pt.record.data.date)}
              </text>
            ) : null,
          )}

          {pathD ? <path className="dc-chart-line" d={pathD} /> : null}

          {coords.map((pt) => {
            const isActive = pt.record.id === activePoint.record.id;
            const dateText = displayIsoDate(pt.record.data.date);
            const sevText = pt.sev ? `, severitate ${formatSeverityLabel(pt.sev)}` : '';
            const riskText = pt.risk
              ? `, semnal clinic item 9 pozitiv (${pt.record.data.answers[8] ?? 0}/3)`
              : '';
            const ariaLabel = `${dateText}: scor ${pt.record.data.score}/${maxScore}${sevText}${riskText}`;
            const classes = [
              'dc-chart-point',
              pt.risk ? 'dc-chart-point-risk' : '',
              isActive ? 'dc-chart-point-active' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <g
                key={pt.record.id}
                className="dc-chart-point-target"
                tabIndex={0}
                role="button"
                aria-label={ariaLabel}
                onMouseEnter={() => setActiveId(pt.record.id)}
                onFocus={() => setActiveId(pt.record.id)}
                onClick={() => setActiveId(pt.record.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveId(pt.record.id);
                  }
                }}
              >
                {/* Transparent hit area: at least 24 px wide (WCAG 2.5.8), up to 44 px. */}
                <circle className="dc-chart-hit" cx={pt.x} cy={pt.y} r={hitRadius} />
                <circle className={classes} cx={pt.x} cy={pt.y} r={isActive ? 7 : 5.5} />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="dc-chart-tooltip" aria-live="polite">
        <span className="dc-chart-tooltip-date">
          {displayIsoDate(activePoint.record.data.date)}
        </span>
        <span className="dc-chart-tooltip-score">
          {activePoint.record.data.score} / {maxScore}
        </span>
        {activePoint.sev ? (
          <span className="dc-scale-severity" data-severity={activePoint.sev}>
            {formatSeverityLabel(activePoint.sev)}
          </span>
        ) : null}
        {activePoint.risk ? (
          <span className="dc-scale-risk-badge">
            <Icon name="alertCircle" className="dc-icon-sm" />
            <span>
              Item 9 pozitiv ({activePoint.record.data.answers[8] ?? 0}/3) — Semnal clinic
            </span>
          </span>
        ) : null}
      </div>
    </section>
  );
}
