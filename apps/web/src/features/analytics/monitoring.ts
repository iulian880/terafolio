import type { BrowserCounter } from '@terafolio/shared';
import { browserCount, metricsEnabled } from '../landing/site-events';

// A local ceiling prevents an error loop from generating a stream of reports.
// The event, message, rejected value, filename and stack never cross this boundary.
const recorded = new Map<BrowserCounter, number>();
function increment(kind: BrowserCounter) {
  if (!metricsEnabled()) return;
  const count = recorded.get(kind) ?? 0;
  if (count >= 3) return;
  recorded.set(kind, count + 1);
  browserCount(kind);
}
export function reportRenderError() {
  increment('render');
}
export function installAppMonitoring() {
  recorded.clear();
  increment('boot');
  const onError = (event: Event) => {
    if (event instanceof ErrorEvent) increment('runtime');
    else if (event.target instanceof HTMLScriptElement || event.target instanceof HTMLLinkElement)
      increment('resource');
  };
  const onRejection = (event: Event) => {
    if (!event.defaultPrevented) increment('promise');
  };
  window.addEventListener('error', onError, true);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError, true);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
