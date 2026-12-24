import { b64u } from '@terafolio/shared';
import { rewrapForPassword } from '../../crypto/account';
import { dekProof } from '../../crypto/dek';

export async function passwordUpdate(userId: string, raw: Uint8Array, password: string) {
  const keys = await rewrapForPassword(userId, raw, password);
  let proof: Uint8Array | undefined;
  try {
    proof = await dekProof(raw);
    return {
      newAuthKey: b64u.encode(keys.authKey),
      newKdfSalt: b64u.encode(keys.kdfSalt),
      newKdfParams: keys.kdfParams,
      newWrappedDekPassword: keys.wrappedDekPassword,
      dekProof: b64u.encode(proof),
    };
  } finally {
    keys.authKey.fill(0);
    proof?.fill(0);
  }
}
