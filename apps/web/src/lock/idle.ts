/** Fired on window when the idle timer expires, so entry screens can drop typed secrets. */
export const IDLE_EVENT = 'tf-idle';

export function startIdleLock({
  minutes,
  onIdle,
  now = Date.now,
  target = window,
  doc = globalThis.document,
}: {
  minutes: () => number;
  onIdle: () => void;
  now?: () => number;
  target?: EventTarget;
  doc?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}) {
  let last = now(),
    done = false;
  function check() {
    if (!done && now() - last >= minutes() * 60000) {
      done = true;
      onIdle();
    }
  }
  const activity = () => {
    check();
    last = now();
  };
  const onVisibility = () => {
    if (doc?.visibilityState === 'visible') check();
  };
  const events = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'];
  for (const event of events)
    target.addEventListener(event, activity, { capture: true, passive: true });
  target.addEventListener('focus', check);
  target.addEventListener('pageshow', check);
  doc?.addEventListener('visibilitychange', onVisibility);
  const timer = setInterval(check, 5000);
  return () => {
    clearInterval(timer);
    for (const event of events) target.removeEventListener(event, activity, true);
    target.removeEventListener('focus', check);
    target.removeEventListener('pageshow', check);
    doc?.removeEventListener('visibilitychange', onVisibility);
  };
}
