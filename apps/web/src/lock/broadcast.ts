const CHANNEL = 'terafolio-lock';
/** Tabs still running a version from before 2026-12-24 listen here (docs/redenumire-terafolio.md). */
const OLD_CHANNEL = 'dc-lock';
const tab = crypto.randomUUID();

function post(name: string, message: Record<string, unknown>) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(name);
  channel.postMessage(message);
  channel.close();
}
/** `updated` tells newer tabs, which listen on both channels, that this one is not for them. */
export function lockOlderTabs() {
  post(OLD_CHANNEL, { type: 'lock', tab, updated: true });
}
export function broadcastLock() {
  post(CHANNEL, { type: 'lock', tab });
  lockOlderTabs();
}
export function onRemoteLock(cb: () => void, receiver: string = tab) {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channels = [CHANNEL, OLD_CHANNEL].map((name) => {
    const channel = new BroadcastChannel(name);
    channel.onmessage = (e) => {
      if (e.data?.type === 'lock' && e.data.tab !== receiver && !e.data.updated) cb();
    };
    return channel;
  });
  return () => channels.forEach((channel) => channel.close());
}
