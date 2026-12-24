import { ALLOWED_LOGO_MIMES, MAX_LOGO_BYTES, PROFILE_ID, type LogoMime } from '@terafolio/shared';
import { deleteEncryptedBlob, downloadEncryptedBlob, uploadEncryptedBlob } from './blob-store';
import { selectProfile, useEntities } from './entities';
import { saveQueue } from './save-queue';
import { vault } from './vault';

export interface PracticeLogo {
  bytes: Uint8Array;
  mime: LogoMime;
}

/** Encrypts the logo as a pinned blob, points the profile at it, then drops the previous blob. */
export async function uploadPracticeLogo(bytes: Uint8Array, declaredMime: string): Promise<void> {
  if (!vault.isUnlocked()) throw Error('locked');
  const epoch = vault.epoch;
  const previous = selectProfile(useEntities.getState()).logoBlobId ?? null;
  const uploaded = await uploadEncryptedBlob(bytes, {
    maxBytes: MAX_LOGO_BYTES,
    declaredMime,
    allowedMimes: ALLOWED_LOGO_MIMES,
    pinOffline: true,
    kind: 'logo',
  });
  if (!vault.isUnlocked() || vault.epoch !== epoch) throw Error('expired');
  useEntities.getState().put('profile', PROFILE_ID, {
    logoBlobId: uploaded.blobId,
    logoMime: uploaded.mime as LogoMime,
  });
  await saveQueue.flush();
  if (previous && previous !== uploaded.blobId) await deleteEncryptedBlob(previous);
}

export async function removePracticeLogo(): Promise<void> {
  if (!vault.isUnlocked()) throw Error('locked');
  const previous = selectProfile(useEntities.getState()).logoBlobId ?? null;
  useEntities.getState().put('profile', PROFILE_ID, { logoBlobId: null, logoMime: null });
  await saveQueue.flush();
  if (previous) await deleteEncryptedBlob(previous);
}

/** Decrypted logo bytes, or null when none is configured or it cannot be loaded. */
export async function loadPracticeLogo(): Promise<PracticeLogo | null> {
  const profile = selectProfile(useEntities.getState());
  if (!profile.logoBlobId || !profile.logoMime) return null;
  try {
    const bytes = await downloadEncryptedBlob(profile.logoBlobId);
    return { bytes, mime: profile.logoMime };
  } catch {
    return null;
  }
}
