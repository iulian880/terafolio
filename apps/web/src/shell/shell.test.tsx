import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIENT_DEFAULTS } from '@terafolio/shared';
import { useInbox, type WaitingReply } from '../features/portal/inbox';
import { useEntities, type ClientRecord } from '../local/entities';
import { AppShell } from './AppShell';
import { NAV_ITEMS } from './nav';

function mockMatchMedia(matchesDesktop: boolean) {
  const listeners = new Set<() => void>();
  const mql = {
    matches: matchesDesktop,
    media: '(min-width: 1024px)',
    onchange: null,
    addEventListener: vi.fn((_event: string, cb: () => void) => {
      listeners.add(cb);
    }),
    removeEventListener: vi.fn((_event: string, cb: () => void) => {
      listeners.delete(cb);
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;

  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      ...mql,
      media: query,
      matches: query.includes('1024') ? matchesDesktop : false,
    })),
  );
  return (matches: boolean) => {
    matchesDesktop = matches;
    act(() => {
      for (const listener of listeners) listener();
    });
  };
}

describe('NAV_ITEMS', () => {
  it('starts the day first and keeps every destination in order', () => {
    expect(NAV_ITEMS.map(({ id, to, icon }) => [id, to, icon])).toEqual([
      ['astazi', '/astazi', 'today'],
      ['calendar', '/calendar', 'calendar'],
      ['biblioteca', '/biblioteca', 'library'],
      ['rapoarte', '/rapoarte', 'barChart'],
      ['setari', '/setari', 'settings'],
    ]);
  });
});

describe('AppShell', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps unsaved input and focus across live mobile/desktop changes', async () => {
    const resize = mockMatchMedia(false);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AppShell>
          <input aria-label="Notă" />
        </AppShell>
      </MemoryRouter>,
    );
    const input = screen.getByRole('textbox');
    await user.type(input, 'În lucru');
    for (const desktop of [true, false]) {
      resize(desktop);
      expect(screen.getByTestId(desktop ? 'desktop-sidebar' : 'mobile-bottom-nav')).toBeVisible();
      expect(screen.getByRole('textbox')).toHaveValue('În lucru');
      expect(input).toHaveFocus();
    }
  });

  it('brands the shell with the Terafolio icon, not the old DC initials', () => {
    for (const desktop of [false, true]) {
      mockMatchMedia(desktop);
      const { container, unmount } = render(
        <MemoryRouter>
          <AppShell>Conținut</AppShell>
        </MemoryRouter>,
      );
      const brand = container.querySelector('.tf-brand-id');
      expect(brand?.querySelector('img[src="/icons/icon.svg"]')).not.toBeNull();
      expect(brand?.textContent).not.toContain('DC');
      unmount();
    }
  });

  describe('cu răspunsuri necitite de la pacienți', () => {
    const recordId = '01890000-0000-7000-8000-000000000001';
    const dossier: ClientRecord = {
      kind: 'client',
      id: recordId,
      data: { ...CLIENT_DEFAULTS, code: 'MP', number: 1, numberProvisional: false, startDate: '' },
      fields: {},
      conflicts: [],
      deletedHlc: null,
      createdAt: 0,
      updatedAt: 0,
    };
    const row: WaitingReply = { recordId, iv: 'm'.repeat(16), expiresAt: '2097-01-01T00:00:00Z' };
    afterEach(() => {
      act(() => {
        useInbox.setState({ items: [] });
        useEntities.setState({ records: new Map() });
      });
    });

    it('pune un semn pe „Astăzi” din orice alt ecran, fără să îi schimbe numele', () => {
      useEntities.setState({ records: new Map([[recordId, dossier]]) });
      for (const desktop of [false, true]) {
        mockMatchMedia(desktop);
        const { unmount } = render(
          <MemoryRouter initialEntries={['/calendar']}>
            <AppShell>Conținut</AppShell>
          </MemoryRouter>,
        );
        const today = screen.getByRole('link', { name: 'Astăzi' });
        expect(today).not.toHaveAccessibleDescription();
        act(() => useInbox.setState({ items: [row] }));
        expect(screen.getByRole('link', { name: 'Astăzi' })).toHaveAccessibleDescription(
          '1 răspuns de la pacienți',
        );
        expect(screen.getByRole('link', { name: 'Calendar' })).not.toHaveAccessibleDescription();
        unmount();
        useInbox.setState({ items: [] });
      }
    });

    it('nu mai arată semnul pe primul ecran, unde răspunsurile se văd', () => {
      mockMatchMedia(false);
      useEntities.setState({ records: new Map([[recordId, dossier]]) });
      useInbox.setState({ items: [row] });
      render(
        <MemoryRouter initialEntries={['/astazi']}>
          <AppShell>Conținut</AppShell>
        </MemoryRouter>,
      );
      expect(screen.getByRole('link', { name: 'Astăzi' })).not.toHaveAccessibleDescription();
    });
  });

  it('omits the desktop lock action without a handler', () => {
    mockMatchMedia(true);
    render(
      <MemoryRouter>
        <AppShell>Conținut</AppShell>
      </MemoryRouter>,
    );
    expect(screen.queryByRole('button', { name: /blochează acum/i })).toBeNull();
  });

  it('AppShell renders bottom bar under 1024px and sidebar at >=1024px', () => {
    mockMatchMedia(false);
    const { unmount } = render(
      <MemoryRouter initialEntries={['/setari']}>
        <AppShell>
          <div>Conținut principal</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('mobile-bottom-nav')).toBeInTheDocument();
    expect(screen.queryByTestId('desktop-sidebar')).not.toBeInTheDocument();
    unmount();

    mockMatchMedia(true);
    render(
      <MemoryRouter initialEntries={['/setari']}>
        <AppShell>
          <div>Conținut principal</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('desktop-sidebar')).toBeInTheDocument();
    expect(screen.queryByTestId('mobile-bottom-nav')).not.toBeInTheDocument();
  });

  it("AppShell persists sidebar collapse state in localStorage['terafolio.sidebar']", async () => {
    mockMatchMedia(true);
    const user = userEvent.setup();

    const { unmount } = render(
      <MemoryRouter initialEntries={['/setari']}>
        <AppShell>
          <div>Conținut principal</div>
        </AppShell>
      </MemoryRouter>,
    );

    const sidebar = screen.getByTestId('desktop-sidebar');
    expect(sidebar).toHaveAttribute('data-collapsed', 'false');

    const toggleBtn = screen.getByRole('button', { name: /restrânge/i });
    await user.click(toggleBtn);

    expect(sidebar).toHaveAttribute('data-collapsed', 'true');
    expect(localStorage.getItem('terafolio.sidebar')).toBe('true');

    unmount();

    // Re-mount and verify persisted collapsed state is restored
    render(
      <MemoryRouter initialEntries={['/setari']}>
        <AppShell>
          <div>Conținut principal</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(screen.getByTestId('desktop-sidebar')).toHaveAttribute('data-collapsed', 'true');
  });

  it('AppShell invokes onLockNow and renders optional slots', async () => {
    mockMatchMedia(true);
    const user = userEvent.setup();
    const onLockNow = vi.fn();

    render(
      <MemoryRouter initialEntries={['/setari']}>
        <AppShell
          onLockNow={onLockNow}
          banner={<div>Banner test</div>}
          headerExtra={<div>Header extra</div>}
          sidebarExtra={<div>Sidebar extra</div>}
        >
          <div>Conținut principal</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(screen.getByText('Banner test')).toBeInTheDocument();
    expect(screen.getByText('Header extra')).toBeInTheDocument();
    expect(screen.getByText('Sidebar extra')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /blochează acum/i }));
    expect(onLockNow).toHaveBeenCalledTimes(1);
  });
});
