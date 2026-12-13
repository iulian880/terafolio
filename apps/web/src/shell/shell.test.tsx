import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from './AppShell';
import { NAV_ITEMS } from './nav';

function mockMatchMedia(matchesDesktop: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const mql = {
    matches: matchesDesktop,
    media: '(min-width: 1024px)',
    onchange: null,
    addEventListener: vi.fn((_event: string, cb: (e: MediaQueryListEvent) => void) => {
      listeners.add(cb);
    }),
    removeEventListener: vi.fn((_event: string, cb: (e: MediaQueryListEvent) => void) => {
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
}

describe('NAV_ITEMS', () => {
  it('Stage 1 contains only setari', () => {
    expect(NAV_ITEMS).toHaveLength(1);
    expect(NAV_ITEMS[0]).toMatchObject({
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
