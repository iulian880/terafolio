import { importDek, unwrapDek, wrapDek } from '../crypto/dek';
import { localDb, type PinRow } from './db';
import { vault } from './vault';
import { unlockWithPin } from './pin';

const random = () => crypto.getRandomValues(new Uint8Array(32));
const context = (userId: string) => 'dc:device-prf:v1:' + userId;
type Binding = Pick<NonNullable<PinRow['passkey']>, 'salt' | 'credentialId'>;
type PasskeyRequest = { signal: AbortSignal; isCurrent: () => boolean };

async function keyFor({ credentialId, salt }: Binding, signal: AbortSignal) {
  signal.throwIfAborted();
  const extension = { prf: { eval: { first: new Uint8Array(salt) } } };
  const credential = await navigator.credentials.get({
    signal,
    publicKey: {
      challenge: random(),
      userVerification: 'required',
      timeout: 60000,
      allowCredentials: [{ id: credentialId, type: 'public-key' }],
      extensions: extension as AuthenticationExtensionsClientInputs,
    },
  });
  if (!(credential instanceof PublicKeyCredential)) throw Error('cancelled');
  const outputs = credential.getClientExtensionResults() as {
    prf?: { results?: { first?: ArrayBuffer } };
  };
  const first = outputs.prf?.results?.first;
  if (!first) throw Error('prf');
  const bytes = new Uint8Array(first);
  try {
    signal.throwIfAborted();
    return await importDek(bytes);
  } finally {
    bytes.fill(0);
  }
}
export async function configurePasskey(
  pin: string,
  enable: boolean,
  { signal, isCurrent }: PasskeyRequest,
) {
  const { userId, epoch } = vault;
  const active = () =>
    !signal.aborted &&
    isCurrent() &&
    vault.isUnlocked() &&
    epoch === vault.epoch &&
    userId === vault.userId;
  if (!userId || !active()) throw Error('locked');
  const before = await localDb.device.get('pin');
  if (!active() || !before || before.userId !== userId) throw Error('pin');
  const verified = await unlockWithPin(pin, Date.now(), userId, true);
  if (!active()) throw Error('locked');
  if (verified.status !== 'ok') return verified;
  let passkey: PinRow['passkey'];
  if (enable) {
    const label = 'Terafolio · ' + crypto.randomUUID().slice(0, 6);
    const cred = await navigator.credentials.create({
      signal,
      publicKey: {
        rp: { name: 'Terafolio' },
        user: { id: random(), name: label, displayName: label },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' },
        ],
        challenge: random(),
        timeout: 60000,
        attestation: 'none',
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'required',
        },
        extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
      },
    });
    if (
      !active() ||
      !(cred instanceof PublicKeyCredential) ||
      !(cred.getClientExtensionResults() as { prf?: { enabled?: boolean } }).prf?.enabled
    )
      throw Error('unsupported');
    const binding = { credentialId: cred.rawId, salt: random() };
    const key = await keyFor(binding, signal);
    if (!active()) throw Error('locked');
    const wrapped = await vault.withDekRaw((raw) => wrapDek(key, raw, context(userId)));
    passkey = { ...binding, wrapped };
  }
  await localDb.transaction('rw', localDb.meta, localDb.device, async () => {
    const row = await localDb.device.get('pin');
    const owner = await localDb.meta.get('userId');
    if (
      !active() ||
      owner?.value !== userId ||
      row?.userId !== userId ||
      before.wrappedDekPin.iv !== row.wrappedDekPin.iv ||
      before.passkey?.wrapped.iv !== row.passkey?.wrapped.iv
    )
      throw Error('expired');
    if (passkey) row.passkey = passkey;
    else delete row.passkey;
    await localDb.device.put(row);
    if (!active()) throw Error('expired');
  });
  return verified;
}

export async function unlockPasskey(userId: string, { signal, isCurrent }: PasskeyRequest) {
  const epoch = vault.epoch;
  const active = () => !signal.aborted && isCurrent() && vault.epoch === epoch;
  const row = await localDb.device.get('pin');
  if (
    !active() ||
    vault.userId !== null ||
    !row?.passkey ||
    row.userId !== userId ||
    row.lockedUntil > Date.now()
  )
    throw Error('unavailable');
  const key = await keyFor(row.passkey, signal);
  if (!active()) throw Error('expired');
  const raw = await unwrapDek(key, row.passkey.wrapped, context(userId));
  try {
    const verified = await localDb.transaction('r', localDb.meta, localDb.device, async () => {
      const owner = await localDb.meta.get('userId');
      const current = await localDb.device.get('pin');
      return (
        owner?.value === userId &&
        current?.userId === userId &&
        current.lockedUntil <= Date.now() &&
        current.wrappedDekPin.iv === row.wrappedDekPin.iv &&
        current.passkey?.wrapped.iv === row.passkey?.wrapped.iv
      );
    });
    if (!verified || !active() || vault.userId !== null) throw Error('expired');
    await vault.unlock({ userId, dekRaw: raw });
    // Lock only the vault opened here, never a later session on this tab.
    if (!active()) {
      if (vault.epoch === epoch && vault.userId === userId) await vault.lock();
      throw Error('expired');
    }
  } finally {
    raw.fill(0);
  }
}
