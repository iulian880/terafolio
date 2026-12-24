import type { AuditEvent, SessionInfo } from '@terafolio/shared';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkError } from '../../api/client';
import { t } from '../../text/ro';
import { clearToasts, ToastRegion } from '../../ui';
import * as accountApi from './account-api';
import { AuditLogPanel } from './AuditLogPanel';
import { SessionsPanel } from './SessionsPanel';

vi.mock('./account-api', () => ({
  listSessions: vi.fn(),
  revokeSession: vi.fn(),
  revokeOtherSessions: vi.fn(),
  listAudit: vi.fn(),
}));

const s = t.security.sessions;
const a = t.security.audit;
const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

function session(id: string, ua: string, current: boolean): SessionInfo {
  return {
    id: id.padEnd(43, 'a'),
    createdAt: '2026-12-01T08:00:00.000Z',
    lastSeenAt: '2026-12-14T09:30:00.000Z',
    ipTrunc: '192.0.2.0',
    userAgent: ua,
    current,
  };
}

beforeEach(() => {
  vi.mocked(accountApi.listSessions).mockResolvedValue([
    session('cur', CHROME, true),
    session('oth', IPHONE, false),
  ]);
  vi.mocked(accountApi.revokeSession).mockResolvedValue(undefined);
  vi.mocked(accountApi.revokeOtherSessions).mockResolvedValue(1);
});

afterEach(() => {
  vi.clearAllMocks();
  clearToasts();
});

describe('SessionsPanel', () => {
  it('lists sessions with device, IP and last activity; the current one cannot be revoked', async () => {
    render(<SessionsPanel />);
    const list = await screen.findByRole('list', { name: s.title });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText('Chrome pe Windows')).toBeVisible();
    expect(within(rows[0] as HTMLElement).getByText(s.thisDevice)).toBeVisible();
    expect(within(rows[0] as HTMLElement).queryByRole('button')).toBeNull();
    expect(within(rows[1] as HTMLElement).getByText(/192\.0\.2\.0/)).toBeVisible();
    expect(within(rows[1] as HTMLElement).getByText(/14\.12\.2026, 11:30/)).toBeVisible();
  });

  it('revokes another session after a custom confirmation', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ToastRegion />
        <SessionsPanel />
      </>,
    );
    await user.click(
      await screen.findByRole('button', { name: s.revokeLabel('Safari pe iPhone') }),
    );
    const dialog = within(screen.getByRole('dialog'));
    vi.mocked(accountApi.listSessions).mockResolvedValue([session('cur', CHROME, true)]);
    await user.click(dialog.getByRole('button', { name: s.revoke }));
    expect(accountApi.revokeSession).toHaveBeenCalledWith('oth'.padEnd(43, 'a'));
    expect(await screen.findByText(s.revoked)).toBeVisible();
    await waitFor(() => expect(screen.queryByText('Safari pe iPhone')).toBeNull());
    expect(screen.queryByRole('button', { name: s.revokeOthers })).toBeNull();
  });

  it('offers to sign out every other device only when there is more than one session', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ToastRegion />
        <SessionsPanel />
      </>,
    );
    await user.click(await screen.findByRole('button', { name: s.revokeOthers }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: s.revokeOthersConfirm }));
    expect(accountApi.revokeOtherSessions).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(s.revokedOthers(1))).toBeVisible();
  });
});

describe('AuditLogPanel', () => {
  function event(type: AuditEvent['type'], minute: number): AuditEvent {
    return {
      type,
      createdAt: `2026-12-14T09:${String(minute).padStart(2, '0')}:00.000Z`,
      ipTrunc: '192.0.2.0',
      userAgent: CHROME,
    };
  }

  it('renders 50 events with Romanian labels', async () => {
    vi.mocked(accountApi.listAudit).mockResolvedValue([
      event('login_esuat', 59),
      ...Array.from({ length: 49 }, (_, i) => event('login', 58 - i)),
    ]);
    render(<AuditLogPanel />);
    const list = await screen.findByRole('list', { name: a.title });
    expect(within(list).getAllByRole('listitem')).toHaveLength(50);
    expect(within(list).getByText(a.types.login_esuat)).toBeVisible();
    expect(a.types.login_esuat).toBe('Autentificare eșuată');
    expect(list.querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-14T09:59:00.000Z');
  });

  it('shows an empty state', async () => {
    vi.mocked(accountApi.listAudit).mockResolvedValue([]);
    render(<AuditLogPanel />);
    expect(await screen.findByText(a.empty)).toBeVisible();
  });

  it('shows a retry banner on network errors', async () => {
    const user = userEvent.setup();
    vi.mocked(accountApi.listAudit).mockRejectedValueOnce(new NetworkError());
    vi.mocked(accountApi.listAudit).mockResolvedValueOnce([event('login', 1)]);
    render(<AuditLogPanel />);
    await user.click(await screen.findByRole('button', { name: t.common.retry }));
    expect(await screen.findByText(a.types.login)).toBeVisible();
  });
});
