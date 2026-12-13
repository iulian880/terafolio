export function broadcastLock() {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('dc-lock');
  channel.postMessage('lock');
  channel.close();
}
export function onRemoteLock(cb: () => void) {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel('dc-lock');
  channel.onmessage = (e) => {
    if (e.data === 'lock') cb();
  };
  return () => channel.close();
}
