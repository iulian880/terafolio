export function startIdleLock({
  minutes,
  onIdle,
  now = Date.now,
  target = window,
}: {
  minutes: () => number;
  onIdle: () => void;
  now?: () => number;
  target?: EventTarget;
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
  const events = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'];
  for (const event of events)
    target.addEventListener(event, activity, { capture: true, passive: true });
  target.addEventListener('focus', check);
  target.addEventListener('pageshow', check);
  const timer = setInterval(check, 5000);
  return () => {
    clearInterval(timer);
    for (const event of events) target.removeEventListener(event, activity, true);
    target.removeEventListener('focus', check);
    target.removeEventListener('pageshow', check);
  };
}
