import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { SiteReport } from '@terafolio/shared';
import { Snapshot, Usage } from './Usage';

const report: SiteReport = {
  today: '2026-04-04',
  olderFlows: {},
  accounts: { total: 15, verified: 12, secured: 5, day: 9, week: 10, month: 10, dau: 4, mau: 8 },
  days: [
    { day: '2026-03-20', metrics: { usage_started: 1 } },
    {
      day: '2026-03-27',
      metrics: { usage_verified: 10, usage_activated: 6, usage_d0: 6, usage_d7: 3 },
    },
  ],
};

afterEach(cleanup);

it('shows visible use separately from background sessions and links to the chart', () => {
  render(<Snapshot report={report} />);
  expect(screen.getByText('50%')).toBeVisible();
  expect(screen.getByRole('link', { name: /Vezi evoluția/ })).toHaveAttribute(
    'href',
    '#stats-report',
  );
});

it('distinguishes a measured zero from a return day that is still in the future', () => {
  render(<Usage report={report} length={30} />);
  expect(screen.getByRole('progressbar', { name: 'Activare' })).toHaveAttribute('value', '6');
  expect(screen.getByRole('progressbar', { name: 'Abandon estimat' })).toHaveAttribute(
    'value',
    '4',
  );
  expect(screen.getByRole('progressbar', { name: 'Ziua 1' })).toHaveAttribute('value', '0');
  expect(screen.getByRole('progressbar', { name: 'Ziua 7' })).toHaveAttribute('value', '3');
  expect(screen.queryByRole('progressbar', { name: 'Ziua 30' })).toBeNull();
  expect(screen.getByText('Fără date')).toBeVisible();
});
