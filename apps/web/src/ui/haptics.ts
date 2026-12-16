/** Browser support is optional. Visual and keyboard feedback never depend on vibration. */
export function pulse(duration = 12) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
  try {
    navigator.vibrate?.(duration);
  } catch {
    /* device policy */
  }
}
