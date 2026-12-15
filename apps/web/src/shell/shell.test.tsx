import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  it('Stage 4 contains biblioteca, calendar, rapoarte, and setari in order', () => {
    expect(NAV_ITEMS).toHaveLength(4);
    expect(NAV_ITEMS[0]).toMatchObject({
      id: 'biblioteca',
      to: '/biblioteca',
      icon: 'library',
    });
    expect(NAV_ITEMS[1]).toMatchObject({
      id: 'calendar',
      to: '/calendar',
      icon: 'calendar',
    });
    expect(NAV_ITEMS[2]).toMatchObject({
      id: 'rapoarte',
      to: '/rapoarte',
      icon: 'barChart',
    });
    expect(NAV_ITEMS[3]).toMatchObject({
      id: 'setari',
      to: '/setari',
      icon: 'settings',
    });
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
      const brand = container.querySelector('.dc-brand-id');
      expect(brand?.querySelector('img[src="/icons/icon.svg"]')).not.toBeNull();
      expect(brand?.textContent).not.toContain('DC');
      unmount();
    }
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

  it("AppShell persists sidebar collapse state in localStorage['dc.sidebar']", async () => {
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
    expect(localStorage.getItem('dc.sidebar')).toBe('true');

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
