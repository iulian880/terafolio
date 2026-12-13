const tab = crypto.randomUUID();
export function broadcastLock() {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('dc-lock');
  channel.postMessage({ type: 'lock', tab });
  channel.close();
}
export function onRemoteLock(cb: () => void, receiver: string = tab) {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel('dc-lock');
  channel.onmessage = (e) => {
    if (e.data?.type === 'lock' && e.data.tab !== receiver) cb();
  };
  return () => channel.close();
}
