import type { MeResponse } from '@dc/shared';
export function nextOnboardingStep(
  me: Pick<MeResponse, 'emailVerified' | 'totpEnabled' | 'recoverySet'>,
  hasPin: boolean,
) {
  if (!me.emailVerified) return '/inregistrare/verificare';
  if (!me.totpEnabled) return '/inregistrare/2fa';
  if (!me.recoverySet) return '/inregistrare/kit-recuperare';
  return hasPin ? null : '/inregistrare/pin';
}
