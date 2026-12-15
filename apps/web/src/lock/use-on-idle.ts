import { useEffect, useLayoutEffect, useRef } from 'react';
import { IDLE_EVENT } from './idle';

/** Runs `onIdle` whenever the idle lock fires, even if the vault was already locked. */
export function useOnIdle(onIdle: () => void) {
  const latest = useRef(onIdle);
  useLayoutEffect(() => {
    latest.current = onIdle;
  });
  useEffect(() => {
    const handler = () => latest.current();
    window.addEventListener(IDLE_EVENT, handler);
    return () => window.removeEventListener(IDLE_EVENT, handler);
  }, []);
}
