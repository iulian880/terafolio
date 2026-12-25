import { aadWrap } from '@terafolio/shared';
import { pinKek } from '../crypto/pin';
import { unwrapDek, wrapDek } from '../crypto/dek';
import { DecryptError } from '../crypto/aead';
import { vault } from './vault';
import { localDb } from './db';

export async function hasPin(userId?: string): Promise<boolean> {
  const pin = await localDb.device.get('pin');
  const owner = userId ?? vault.userId;
  return !!pin && (!owner || pin.userId === owner);
}
export function clearPin() {
  return localDb.device.delete('pin');
}
export async function setPin(pin: string) {
  const userId = vault.userId;
  if (!userId) throw Error('locked');
  // A fresh device secret on every set: an old copy of the PIN bundle (backup, disk image)
  // stops being useful the moment the PIN is changed, even if the old PIN leaks.
  const deviceSecret = crypto.getRandomValues(new Uint8Array(32));
  const pinSalt = crypto.getRandomValues(new Uint8Array(16));
  const kek = await pinKek(pin, pinSalt, deviceSecret);
  const wrappedDekPin = await vault.withDekRaw((raw) => wrapDek(kek, raw, aadWrap(userId, 'pin')));
  await localDb.transaction('rw', localDb.meta, localDb.device, localDb.shortcut, async () => {
    const owner = await localDb.meta.get('userId');
    if (!vault.isUnlocked() || userId !== vault.userId || owner?.value !== userId)
      throw Error('expired');
    await localDb.shortcut.clear();
    await localDb.device.put({
      key: 'pin',
      userId,
      digits: pin.length,
      deviceSecret,
      pinSalt,
      wrappedDekPin,
      failures: 0,
      lockedUntil: 0,
    });
  });
}
type Result =
  | { status: 'ok' | 'wiped' }
  | { status: 'cooldown'; retryInMs: number }
  | { status: 'wrong'; attemptsLeftBeforeCooldown: number };
export async function unlockWithPin(
  pin: string,
  now: number,
  expectedUser?: string,
  verifyOnly = false,
): Promise<Result> {
  const epoch = vault.epoch;
  const row = await localDb.device.get('pin');
  if (!row || (expectedUser && row.userId !== expectedUser)) return { status: 'wiped' };
  if (row.lockedUntil > now) return { status: 'cooldown', retryInMs: row.lockedUntil - now };
  const kek = await pinKek(pin, row.pinSalt, row.deviceSecret);
  let raw: Uint8Array | undefined;
  try {
    raw = await unwrapDek(kek, row.wrappedDekPin, aadWrap(row.userId, 'pin'));
  } catch (error) {
    if (!(error instanceof DecryptError)) throw error;
  }
  try {
    // Re-read inside the write transaction so parallel tabs cannot reuse a failure count.
    const result = await localDb.transaction<Result>(
      'rw',
      localDb.device,
      localDb.meta,
      async () => {
        const current = await localDb.device.get('pin');
        const owner = await localDb.meta.get('userId');
        if (
          !current ||
          current.wrappedDekPin.iv !== row.wrappedDekPin.iv ||
          owner?.value !== row.userId
        )
          return { status: 'wiped' };
        if (current.lockedUntil > now)
          return { status: 'cooldown', retryInMs: current.lockedUntil - now };
        const failures = raw ? 0 : current.failures + 1;
        if (failures >= 10) {
          await clearPin();
          return { status: 'wiped' };
        }
        const lockedUntil = failures === 5 ? now + 30000 : 0;
        await localDb.device.update('pin', {
          failures,
          lockedUntil,
          ...(raw && { digits: pin.length }),
        });
        if (raw) return { status: 'ok' };
        if (lockedUntil) return { status: 'cooldown', retryInMs: 30000 };
        return { status: 'wrong', attemptsLeftBeforeCooldown: 5 - (failures % 5) };
      },
    );
    if (epoch !== vault.epoch) throw Error('expired');
    if (result.status === 'ok' && raw && !verifyOnly) {
      await vault.unlock({ userId: row.userId, dekRaw: raw });
      raw = undefined;
    }
    return result;
  } finally {
    raw?.fill(0);
  }
}
