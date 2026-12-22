import { flushSync } from 'react-dom';

/** Motion explains where something went. It is optional, and off when the system asks for calm. */
export function moves() {
  return (
    typeof document.startViewTransition === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  );
}

/**
 * Turning the phone or resizing the window cuts a running transition short. The new screen is
 * already in place then, so this is not an error, although browsers report it as one.
 */
export function forgiveSkippedTransitions() {
  function calm(event: PromiseRejectionEvent) {
    const { reason } = event;
    if (!(reason instanceof DOMException) || !/transition/i.test(reason.message)) return;
    // Two elements with one name is a mistake in the styles and has to stay visible.
    if (!/duplicate/i.test(reason.message)) event.preventDefault();
  }
  window.addEventListener('unhandledrejection', calm);
  return () => window.removeEventListener('unhandledrejection', calm);
}

/** Ends a running transition. The screen underneath is already the new one. */
function settle() {
  for (const animation of document.getAnimations()) {
    const { effect } = animation;
    if (effect instanceof KeyframeEffect && effect.pseudoElement?.startsWith('::view-transition'))
      animation.finish();
  }
}

/**
 * While a picture of the screen moves, the browser gives every touch to the page as a whole and
 * no button hears it. A touch therefore ends the movement and is passed to what lies under it.
 * The second half of a double tap is not, because it was meant for the previous screen.
 */
export function installPassThrough() {
  let last = { at: -Infinity, x: 0, y: 0 };
  let missed = false;
  let answered = false;
  const near = (event: MouseEvent, reach: number) =>
    Math.hypot(event.clientX - last.x, event.clientY - last.y) < reach;

  function press(x: number, y: number) {
    let frames = 0;
    const pass = () => {
      const target = document.elementFromPoint(x, y);
      if (target && target !== document.documentElement) {
        const control = target.closest<HTMLElement>(
          'a, button, label, input, textarea, select, summary',
        );
        control?.focus({ preventScroll: true });
        control?.click();
      } else if (++frames < 20) {
        settle();
        requestAnimationFrame(pass);
      }
    };
    pass();
  }
  function down(event: PointerEvent) {
    const twice = event.timeStamp - last.at < 400 && near(event, 24);
    last = { at: event.timeStamp, x: event.clientX, y: event.clientY };
    answered = false;
    missed =
      event.target === document.documentElement && event.isPrimary && event.button === 0 && !twice;
    if (missed) settle();
  }
  function up(event: PointerEvent) {
    // A longer or wandering touch was a scroll or a hold, not a tap.
    if (missed && near(event, 12) && event.timeStamp - last.at < 500) {
      answered = true;
      press(event.clientX, event.clientY);
    }
    missed = false;
  }
  function cancel() {
    missed = false;
  }
  function click(event: MouseEvent) {
    // Safari sends no click for such a touch. Other browsers do, and it was already answered.
    if (!answered || !event.isTrusted) return;
    answered = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel, true);
  window.addEventListener('click', click, true);
  return () => {
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancel, true);
    window.removeEventListener('click', click, true);
  };
}

const SELECTED = [
  '[aria-pressed="true"]',
  '[aria-selected="true"]',
  '[aria-current="page"]',
  'label:has(> input:checked)',
];
const items = (track: Element) =>
  Array.from(track.querySelectorAll('a, button, label')).filter((e) => !e.closest('[data-still]'));
const chosen = (track: Element) =>
  items(track).find((item) => SELECTED.some((selector) => item.matches(selector)));

/**
 * Inside `[data-glide="name"]` the marker of the selected item slides over from the previous one.
 * The marker is the item's ::before, so nothing is written on the elements themselves.
 */
export function installGlide() {
  let run = 0;
  function watch(event: Event) {
    if (!(event.target instanceof Element) || !('animate' in Element.prototype)) return;
    const name = event.target.closest<HTMLElement>('[data-glide]')?.dataset.glide;
    if (!name || !moves()) return;
    const find = () => document.querySelector('[data-glide="' + name + '"]');
    const track = find();
    const previous = track && chosen(track);
    if (!previous) return;
    const from = previous.getBoundingClientRect();
    const index = items(track).indexOf(previous);
    const id = ++run;
    let frames = 0;
    const follow = () => {
      if (id !== run) return;
      const now = find();
      const next = now && chosen(now);
      if (!next || items(now).indexOf(next) === index) {
        // A lazy screen replaces the navigation a little later.
        if (++frames < 45) requestAnimationFrame(follow);
        return;
      }
      const to = next.getBoundingClientRect();
      if (!to.width || !to.height) return;
      next.animate(
        [
          {
            transform:
              `translate(${from.left - to.left}px, ${from.top - to.top}px) ` +
              `scale(${from.width / to.width}, ${from.height / to.height})`,
          },
          { transform: 'none' },
        ],
        { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::before' },
      );
    };
    requestAnimationFrame(follow);
  }
  document.addEventListener('pointerdown', watch, true);
  document.addEventListener('keydown', watch, true);
  return () => {
    document.removeEventListener('pointerdown', watch, true);
    document.removeEventListener('keydown', watch, true);
  };
}

/** A sheet or dialog slides away as a picture of itself, while the page is already usable. */
export function dismiss(close: () => void) {
  if (!moves()) return close();
  // Only the sheet moves. The page behind it keeps its place.
  document.documentElement.dataset.route = 'sheet';
  document.startViewTransition(() => flushSync(close));
}

/** A new theme spreads over the whole app from the point that was touched. */
export function ripple(origin: Element, change: () => void) {
  if (!moves()) return change();
  const root = document.documentElement;
  const { left, top, width, height } = origin.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + height / 2;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.ripple = 'true';
  const transition = document.startViewTransition(() => flushSync(change));
  transition.ready
    .then(() =>
      root.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
        {
          duration: 620,
          easing: 'cubic-bezier(0.45, 0, 0.15, 1)',
          pseudoElement: '::view-transition-new(root)',
        },
      ),
    )
    .catch(() => {});
  void transition.finished.finally(() => delete root.dataset.ripple);
}
