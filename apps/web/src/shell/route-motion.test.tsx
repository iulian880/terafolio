import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Link, useNavigate } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { animateRoutes, routeMotion } from './route-motion';

beforeEach(() => {
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: (update: () => unknown) => {
      const done = Promise.resolve(update());
      return { ready: done, finished: done, updateCallbackDone: done, skipTransition: () => {} };
    },
  });
});
afterEach(() => {
  Reflect.deleteProperty(document, 'startViewTransition');
  delete document.documentElement.dataset.route;
});

it('names the direction of a navigation by where the screens sit', () => {
  expect(routeMotion('/astazi', '/calendar')).toBe('right');
  expect(routeMotion('/setari/profil', '/biblioteca')).toBe('left');
  expect(routeMotion('/biblioteca', '/biblioteca/a')).toBe('in');
  expect(routeMotion('/protocoale/a', '/biblioteca/a')).toBe('out');
  expect(routeMotion('/setari/profil', '/setari/aspect')).toBe('swap');
  expect(routeMotion('/calendar', '/calendar')).toBeNull();
});

function Shelf() {
  const navigate = useNavigate();
  return (
    <>
      <Link to="/biblioteca/a">Dosar</Link>
      <button onClick={() => void navigate('/calendar')}>Calendar</button>
    </>
  );
}

it('animates navigations started by links as well as by code', async () => {
  const router = animateRoutes(
    createMemoryRouter(
      [
        { path: '/astazi', element: <Shelf /> },
        { path: '/biblioteca/:id', element: <Shelf /> },
        { path: '/calendar', element: <p>Agenda</p> },
      ],
      { initialEntries: ['/astazi'] },
    ),
  );
  const seen: unknown[] = [];
  router.subscribe((state, { viewTransitionOpts, flushSync }) => {
    // Without flushSync a second quick tap can leave the old screen up (today-week.spec.ts).
    if (viewTransitionOpts && flushSync) seen.push(state.location.pathname);
  });
  render(<RouterProvider router={router} />);
  await userEvent.click(screen.getByRole('link', { name: 'Dosar' }));
  await userEvent.click(screen.getByRole('button', { name: 'Calendar' }));
  expect(seen).toEqual(['/biblioteca/a', '/calendar']);
  expect(document.documentElement.dataset.route).toBe('left');
});
