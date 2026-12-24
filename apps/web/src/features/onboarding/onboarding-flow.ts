import type { MeResponse } from '@terafolio/shared';
export function nextOnboardingStep(
  me: Pick<MeResponse, 'emailVerified' | 'totpEnabled' | 'recoverySet'> &
    Partial<Pick<MeResponse, 'stage'>>,
  pinDecided: boolean,
) {
  if (!me.emailVerified) return '/inregistrare/verificare';
  if (!me.totpEnabled && me.stage !== 'full') return '/inregistrare/2fa';
  if (!me.recoverySet) return '/inregistrare/kit-recuperare';
  return pinDecided ? null : '/inregistrare/pin';
}
