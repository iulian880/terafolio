import { expect, it } from 'vitest';
import { cohorts, estimateMonthlyCost, incidents, navigationInsights, releases } from './business';

it('groups by first visible week and counts only completed days for each milestone', () => {
  const rows = [
    { day: '2026-03-23', metrics: { usage_d0: 10, usage_d1: 6, usage_d7: 4 } },
    { day: '2026-03-29', metrics: { usage_d0: 8, usage_d1: 2, usage_d7: 2 } },
  ];
  expect(cohorts(rows, '2026-04-05')).toEqual({
    monthly: false,
    groups: [
      {
        day: '2026-03-23',
        total: 18,
        returns: [
          { day: 1, eligible: 18, returned: 8 },
          { day: 7, eligible: 10, returned: 4 },
          { day: 30, eligible: 0, returned: 0 },
        ],
      },
    ],
  });
  const extended = [
    ...rows,
    ...Array.from({ length: 89 }, () => ({ day: '2026-04-05', metrics: {} })),
  ];
  expect(cohorts(extended, '2026-04-05').groups[0]?.day).toBe('2026-03-01');
});

it('counts feature use once per sequence and does not infer a drop-off from an unknown next step', () => {
  const result = navigationInsights({ flow_ijj: 100, flow_ae: 5, flow_ijkj: 3, flow_jl: 4 });
  expect(result.total).toBe(7);
  expect(result.mentions).toEqual({ i: 3, j: 7, k: 3, l: 4 });
  expect(result.steps.find(({ from }) => from === 'j')).toMatchObject({
    next: 3,
    other: 4,
    end: 3,
  });
});

it('keeps API errors separate from client incidents across releases and device groups', () => {
  const versions = releases([
    {
      day: '2026-12-21',
      metrics: { app_20261221a_render_phone: 2, api_20261221a_request_other: 23 },
    },
    {
      day: '2026-12-22',
      metrics: {
        app_20261221a_resource_tablet: 1,
        api_20261221a_error_other: 3,
        app_20261221a_error_phone: 99,
        api_20261221a_render_phone: 99,
        app_20261222a_boot_phone: 5,
      },
    },
  ]);
  expect(versions).toHaveLength(2);
  expect(versions[0]?.version).toBe('20261222a');
  const older = versions[1];
  if (!older) throw Error('missing release');
  expect(older).toMatchObject({
    first: '2026-12-21',
    last: '2026-12-22',
    counts: { error: 3, request: 23 },
  });
  expect(incidents(older.counts)).toBe(3);
  expect(incidents(older.devices.phone)).toBe(2);
  expect(incidents(older.devices.tablet)).toBe(1);
});

it('accepts local decimal storage prices and distinguishes free from unspecified', () => {
  expect(estimateMonthlyCost(2 * 1024 ** 3, '0,75')).toBe(1.5);
  expect(estimateMonthlyCost(100, '0')).toBe(0);
  for (const invalid of ['', ' ', '-9', 'not a price', '2,5.6', '1e100'])
    expect(estimateMonthlyCost(100, invalid)).toBeNull();
});
