import type { createBrowserRouter } from 'react-router';
import { moves } from '../ui/motion';
import { NAV_ITEMS } from './nav';

type Router = ReturnType<typeof createBrowserRouter>;
export type RouteMotion = 'in' | 'out' | 'left' | 'right' | 'swap' | 'still';

const screens = NAV_ITEMS.map((item) => item.to);
const depth = (path: string) => (path.startsWith('/protocoale/') ? 9 : path.split('/').length);

/** Deeper screens open towards the viewer, neighbouring sections slide sideways. */
export function routeMotion(from: string, to: string): RouteMotion | null {
  if (from === to) return null;
  const section = (path: string) =>
    screens.findIndex((s) => path === s || path.startsWith(s + '/'));
  const a = section(from);
  const b = section(to);
  const protocol = to.startsWith('/protocoale/') || from.startsWith('/protocoale/');
  if (a === b || protocol) {
    const step = depth(to) - depth(from);
    return step > 0 ? 'in' : step < 0 ? 'out' : 'swap';
  }
  if (a < 0 || b < 0) return 'swap';
  return b > a ? 'right' : 'left';
}

/** Every navigation, from links, buttons or the back button, moves the same way. */
export function animateRoutes(router: Router) {
  let current = router.state.location.pathname;
  // iOS already slides the page itself when someone swipes back from the edge.
  let native = false;
  window.addEventListener(
    'popstate',
    (event) => {
      native = event.hasUAVisualTransition;
    },
    { capture: true },
  );
  type Options = { viewTransition?: boolean };
  const go = router.navigate.bind(router) as (to: unknown, options?: Options) => Promise<void>;
  const target = (to: unknown) =>
    typeof to === 'string' ? to : (to as { pathname?: string } | null)?.pathname;
  router.navigate = ((to: unknown, options?: Options) => {
    native = false;
    const path = target(to)?.split(/[?#]/)[0];
    if (typeof to === 'number' || !path?.startsWith('/') || !moves()) return go(to, options);
    // On a wide screen the dossier opens beside the shelf, so the page itself stays still.
    const beside =
      window.matchMedia('(min-width: 1024px)').matches &&
      current.startsWith('/biblioteca') &&
      path.startsWith('/biblioteca');
    // A link always sends its own `viewTransition`, usually undefined.
    const viewTransition =
      options?.viewTransition ?? (!beside && routeMotion(current, path) !== null);
    if (!viewTransition) return go(to, options);
    // The screen is drawn synchronously (below), which React refuses inside an effect. Redirects
    // start in effects, so the navigation waits for them to end.
    return Promise.resolve().then(() => go(to, { ...options, viewTransition }));
  }) as Router['navigate'];
  // Animated screens are drawn in one go. When the router spreads the change over several renders,
  // a second tap made while the first transition starts changes the address and leaves the old
  // screen up. The back button takes the same path.
  const listen = router.subscribe.bind(router);
  router.subscribe = (listener) =>
    listen((state, change) =>
      listener(state, { ...change, flushSync: change.flushSync || !!change.viewTransitionOpts }),
    );
  // Runs before the provider takes the picture of the old screen.
  router.subscribe((state) => {
    const next = state.location.pathname;
    if (next === current) return;
    const motion = routeMotion(current, next);
    if (motion) document.documentElement.dataset.route = native ? 'still' : motion;
    current = next;
  });
  return router;
}

/** The one folder on the shelf that turns into the cover of the open dossier, and back. */
export function markFolder(folder: Element | null | undefined) {
  for (const old of document.querySelectorAll('[data-opening]'))
    old.removeAttribute('data-opening');
  folder?.setAttribute('data-opening', '');
}
