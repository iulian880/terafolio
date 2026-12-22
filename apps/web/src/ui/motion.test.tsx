import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgiveSkippedTransitions, installPassThrough } from './motion';

let stop: () => void;
beforeEach(() => {
  stop = forgiveSkippedTransitions();
});
afterEach(() => stop());

function reject(reason: unknown) {
  const event = new Event('unhandledrejection', { cancelable: true });
  Object.assign(event, { reason });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

it('a transition cut short is not an error, anything else still is', () => {
  const skipped = 'Transition was aborted because of invalid state. Viewport size changed';
  expect(reject(new DOMException(skipped, 'InvalidStateError'))).toBe(true);
  expect(reject(new DOMException('Skipped ViewTransition', 'AbortError'))).toBe(true);
  expect(
    reject(
      new DOMException(
        'Transition was aborted because of invalid state. Duplicate view-transition-name value',
        'InvalidStateError',
      ),
    ),
  ).toBe(false);
  expect(reject(new DOMException('Quota exceeded', 'QuotaExceededError'))).toBe(false);
  expect(reject(new Error('transition'))).toBe(false);
});

/** What a browser does while a transition runs: the whole page is hit, never the button. */
function touch(at: number, x: number, y: number, drift = 0) {
  for (const [type, time, left] of [
    ['pointerdown', at, x],
    ['pointerup', at + 60, x + drift],
  ] as const) {
    const event = new MouseEvent(type, { bubbles: true, clientX: left, clientY: y });
    Object.defineProperties(event, { isPrimary: { value: true }, timeStamp: { value: time } });
    document.documentElement.dispatchEvent(event);
  }
}

it('passes a touch made during a transition to the button under it, but not a double tap', () => {
  const pressed = vi.fn();
  document.body.innerHTML = '<button><span>Calendar</span></button>';
  document.querySelector('button')?.addEventListener('click', pressed);
  document.getAnimations = () => [];
  document.elementFromPoint = () => document.querySelector('span');
  const uninstall = installPassThrough();
  touch(1000, 40, 800);
  expect(pressed).toHaveBeenCalledTimes(1);
  touch(1150, 44, 802);
  expect(pressed).toHaveBeenCalledTimes(1);
  touch(1300, 200, 800);
  expect(pressed).toHaveBeenCalledTimes(2);
  touch(1900, 200, 800);
  expect(pressed).toHaveBeenCalledTimes(3);
  // A finger that moved was scrolling.
  touch(2600, 200, 800, 40);
  expect(pressed).toHaveBeenCalledTimes(3);
  uninstall();
  Reflect.deleteProperty(document, 'getAnimations');
  Reflect.deleteProperty(document, 'elementFromPoint');
  document.body.innerHTML = '';
});
