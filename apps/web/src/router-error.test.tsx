import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { routes } from './router';
import { useSession } from './features/auth/auth-state';
import { vault } from './local/vault';

// A page chunk that cannot be fetched (flaky network, or a deploy replaced its file).
vi.mock('./features/landing/LandingScreen', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

it('shows a Romanian reload screen when a page cannot load', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useSession.setState({ me: null, route: '/bun-venit', epoch: vault.epoch });
  const router = createMemoryRouter(routes, { initialEntries: ['/bun-venit'] });
  render(<RouterProvider router={router} />);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Pagina nu s-a putut afișa' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reîncarcă pagina' })).toBeInTheDocument();
});
