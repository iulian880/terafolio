import { localDb } from './db';
export function getDeviceId(): Promise<string> {
  return localDb.transaction('rw', localDb.meta, async () => {
    const saved = await localDb.meta.get('deviceId');
    if (saved) return String(saved.value);
    const id = crypto.randomUUID();
    await localDb.meta.put({ key: 'deviceId', value: id });
    return id;
  });
}
