import { aadWrap, b64u, DeviceUnlockResponse } from '@terafolio/shared';
import { api } from '../api/client';
import { unwrapDek, wrapDek } from '../crypto/dek';
import { DecryptError } from '../crypto/aead';
import { localDb } from './db';
import { vault } from './vault';

// Neither the local database nor the server alone has the two inputs needed for this KEK.
// The session contribution is fetched on every use. Never persist it in the browser.
async function sessionKek(userId: string, key: CryptoKey) {
  const session = await api.post('/auth/unlock/device', {}, DeviceUnlockResponse, {
    'X-Terafolio-User': userId,
  });
  if (session.userId !== userId) throw Error('different account');
  const salt = new Uint8Array(b64u.decode(session.salt));
  try {
    return await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt,
        info: new TextEncoder().encode(aadWrap(userId, 'device')),
      },
      key,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } finally {
    salt.fill(0);
  }
}

export async function skipPin(renew = false) {
  const { userId, epoch } = vault;
  if (!userId) throw Error('locked');
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey']);
  raw.fill(0);
  const kek = await sessionKek(userId, key);
  const wrapped = await vault.withDekRaw((dek) => wrapDek(kek, dek, aadWrap(userId, 'device')));
  await localDb.transaction('rw', localDb.meta, localDb.device, localDb.shortcut, async () => {
    const owner = await localDb.meta.get('userId');
    if (renew && (!(await localDb.shortcut.get(userId)) || (await localDb.device.get('pin'))))
      throw Error('changed');
    if (!vault.isUnlocked() || epoch !== vault.epoch || owner?.value !== userId)
      throw Error('expired');
    await localDb.device.delete('pin');
    await localDb.shortcut.put({ userId, key, wrapped });
  });
}

export async function unlockDevice(userId: string, automatic = false) {
  const epoch = vault.epoch;
  const row = await localDb.shortcut.get(userId);
  if (!row || (automatic && row.locked) || epoch !== vault.epoch) return false;
  const kek = await sessionKek(userId, row.key);
  let raw: Uint8Array | undefined;
  try {
    raw = await unwrapDek(kek, row.wrapped, aadWrap(userId, 'device'));
    const valid = await localDb.transaction(
      'rw',
      localDb.meta,
      localDb.device,
      localDb.shortcut,
      async () => {
        const current = await localDb.shortcut.get(userId);
        if (
          !current ||
          current.wrapped.iv !== row.wrapped.iv ||
          (automatic && current.locked) ||
          (await localDb.meta.get('userId'))?.value !== userId ||
          (await localDb.device.get('pin')) ||
          epoch !== vault.epoch
        )
          return false;
        if (current.locked) await localDb.shortcut.update(userId, { locked: false });
        return true;
      },
    );
    if (!valid || epoch !== vault.epoch) return false;
    await vault.unlock({ userId, dekRaw: raw });
    return true;
  } catch (e) {
    if (e instanceof DecryptError) return false;
    throw e;
  } finally {
    raw?.fill(0);
  }
}
