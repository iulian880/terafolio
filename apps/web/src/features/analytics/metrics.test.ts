import { describe, expect, it } from 'vitest';
import { pageIds, SiteReport } from '@terafolio/shared';
import { screenCode } from '../landing/site-events';
import { csv, monthly, pages, popularity, series, totals, usageSummary } from './metrics';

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
  it('covers every public page and ranks only known workspace screen classes', () => {
    expect(Object.keys(pages).sort()).toEqual(pageIds.map((id) => 'view_' + id).sort());
    expect(
      popularity({ flow_aijki: 2, flow_lj: 4, flow_jj: 10, flow_junknown: 1, view_demo: 5 }),
    ).toEqual({ i: 4, j: 6, k: 2, l: 4 });
  });
  it('uses only completed local days, with distinct eligible bases for each milestone', () => {
    const report = SiteReport.parse({
      today: '2026-04-04',
      olderFlows: {},
      accounts: { total: 42, verified: 39, secured: 6, day: 4, week: 5, month: 7 },
      days: [
        { day: '2026-01-02', metrics: { usage_d0: 4, usage_d30: 1 } },
        { day: '2026-03-04', metrics: { usage_d0: 3, usage_d30: 2 } },
        {
          day: '2026-03-27',
          metrics: { usage_d0: 8, usage_d7: 4, usage_verified: 10, usage_activated: 7 },
        },
        { day: '2026-03-28', metrics: { usage_d0: 5, usage_d7: 3 } },
        { day: '2026-03-29', metrics: { usage_verified: 2, usage_activated: 2 } },
        { day: '2026-04-02', metrics: { usage_d0: 4 } },
        { day: '2026-04-03', metrics: { usage_d0: 8, usage_d1: 6 } },
      ],
    });
    expect(usageSummary(report, 7)).toEqual({
      verified: 10,
      activated: 7,
      abandoned: 3,
      retention: [
        { day: 1, total: 17, returned: 0 },
        { day: 7, total: 8, returned: 4 },
        { day: 30, total: 3, returned: 2 },
      ],
    });
    expect(usageSummary(report, 0).retention[2]).toEqual({ day: 30, total: 7, returned: 3 });
    const data = csv(series(report, 7), '2026-03-01', '2026-03-15').split('\r\n');
    expect(data.at(-2)?.endsWith(';0;;;')).toBe(true);
    expect(data.at(-3)?.endsWith(';8;;;')).toBe(true);
  });
});
