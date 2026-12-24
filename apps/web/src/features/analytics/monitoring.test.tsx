import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RELEASE } from '@terafolio/shared';
import { getFeedbackAvailability, voteFeedback } from '../settings/account-api';
import { installAppMonitoring, reportRenderError } from './monitoring';
import { QuickFeedback } from './QuickFeedback';

vi.mock('../settings/account-api', () => ({
  getFeedbackAvailability: vi.fn(),
  voteFeedback: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('caps counters, discards resource URLs and never attaches session credentials or a referrer', () => {
  vi.stubEnv('PROD', true);
  const send = vi.fn().mockResolvedValue(new Response());
  vi.stubGlobal('fetch', send);
  const stop = installAppMonitoring();
  const script = document.createElement('script');
  script.src = '/private-path.js';
  document.body.append(script);
  try {
    script.dispatchEvent(new Event('error'));
    for (let i = 0; i < 10; i++) reportRenderError();
  } finally {
    stop();
    script.remove();
  }
  expect(send.mock.calls.map(([, options]) => options.body)).toEqual(
    ['boot', 'resource', 'render', 'render', 'render'].map((kind) => 'app_' + RELEASE + '_' + kind),
  );
  for (const [url, options] of send.mock.calls) {
    expect(url).toBe('/api/site-event');
    expect(options).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
  }
});

it.each([{ doNotTrack: '1' }, { globalPrivacyControl: true }, { onLine: false }])(
  'skips both monitoring and the optional feedback request for %o',
  (preferences) => {
    vi.stubEnv('PROD', true);
    vi.stubGlobal('navigator', { onLine: true, ...preferences });
    const send = vi.fn();
    vi.stubGlobal('fetch', send);
    const stop = installAppMonitoring();
    reportRenderError();
    stop();
    render(<QuickFeedback />);
    expect(send).not.toHaveBeenCalled();
    expect(getFeedbackAvailability).not.toHaveBeenCalled();
  },
);

it('submits only the chosen feedback category for an eligible account', async () => {
  vi.stubEnv('PROD', true);
  vi.mocked(getFeedbackAvailability).mockResolvedValue({ available: true });
  vi.mocked(voteFeedback).mockResolvedValue(undefined);
  render(<QuickFeedback />);
  expect(getFeedbackAvailability).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText('Ce ai vrea să îmbunătățim?'));
  const button = await screen.findByRole('button', { name: 'Trimite votul' });
  expect(getFeedbackAvailability).toHaveBeenCalledOnce();
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'mobile' } });
  fireEvent.click(button);
  expect(await screen.findByText(/Am înregistrat votul/)).toBeVisible();
  expect(voteFeedback).toHaveBeenCalledExactlyOnceWith({ topic: 'mobile' });
});
