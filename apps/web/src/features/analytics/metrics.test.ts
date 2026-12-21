import { describe, expect, it } from 'vitest';
import { SiteReport } from '@dc/shared';
import { screenCode } from '../landing/site-events';
import { csv, monthly, series, totals } from './metrics';

describe('Statistici Terafolio', () => {
  it('includes older data only in the lifetime view and leaves unavailable cells blank', () => {
    const report = SiteReport.parse({
      today: '2026-07-12',
      olderFlows: {},
      accounts: { total: 9, verified: 8, secured: 5, day: 1, week: 3, month: 7 },
      days: [
        { day: '2025-01-14', metrics: { registered: 2 } },
        { day: '2025-02-01', metrics: { tracking_started: 1, view_home: 8, source_chatgpt: 5 } },
        { day: '2026-07-12', metrics: { view_offline: 2, source_perplexity: 1, registered: 7 } },
      ],
    });
    const all = series(report, 0);
    expect(totals(all)).toMatchObject({ views: 10, ai: 6, registered: 9 });
    expect(totals(series(report, 90))).toMatchObject({ views: 2, ai: 1, registered: 7 });
    expect(monthly(all)).toHaveLength(19);
    expect(totals(monthly(all))).toEqual(totals(all));
    expect(csv(all, '2025-02-01')).toContain('2025-01-14;;;2;');
  });
  it('reduces private routes to a fixed vocabulary before aggregation', () => {
    expect(screenCode('/biblioteca/synthetic-client')).toBe('j');
    expect(screenCode('/protocoale/synthetic-session')).toBe('k');
    expect(screenCode('/setari/statistici')).toBeUndefined();
    expect(screenCode('/unknown')).toBeUndefined();
  });
});
