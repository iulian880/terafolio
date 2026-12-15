import { Hono } from 'hono';
import type { AppDeps } from '../app.js';
import { registerSessionRoutes } from '../account/routes.js';
import { handleRegenerateBackupCodes } from './backup-codes.js';
import { handleDeviceResetComplete, handleDeviceResetRequest } from './device-reset.js';
import { handleLogin } from './login.js';
import { handleLogout, handleMe } from './me.js';
import { handlePasswordChange } from './password-change.js';
import { handlePrelogin } from './prelogin.js';
import { handleRecoveryComplete, handleRecoveryRequest, handleRecoveryStart } from './recovery.js';
import { handleRegister } from './register.js';
import { handleAcceptTerms } from './terms.js';
import { type AppEnv, requireSession } from './session.js';
import { handleTotpConfirm, handleTotpSetup } from './totp.js';
import { handleTotpLostCancel, handleTotpLostConfirm, handleTotpLostRequest } from './totp-lost.js';
import { handleUnlock } from './unlock.js';
import { handleVerifyEmail, handleVerifyEmailResend } from './verify-email.js';

export function createAuthRoutes(deps: AppDeps): Hono<AppEnv> {
  const router = new Hono<AppEnv>();

  router.post('/prelogin', handlePrelogin(deps));
  router.post('/register', handleRegister(deps));
  router.post('/verify-email', requireSession(deps, 'onboarding'), handleVerifyEmail(deps));
  router.post(
    '/verify-email/resend',
    requireSession(deps, 'onboarding'),
    handleVerifyEmailResend(deps),
  );
  router.post('/2fa/setup', requireSession(deps, 'any'), handleTotpSetup(deps));
  router.post('/2fa/confirm', requireSession(deps, 'any'), handleTotpConfirm(deps));
  router.post(
    '/2fa/backup-codes/regenerate',
    requireSession(deps, 'full'),
    handleRegenerateBackupCodes(deps),
  );
  router.post('/2fa/lost/request', handleTotpLostRequest(deps));
  router.post('/2fa/lost/confirm', handleTotpLostConfirm(deps));
  router.post('/2fa/lost/cancel', requireSession(deps, 'full'), handleTotpLostCancel(deps));
  router.post('/login', handleLogin(deps));
  router.post('/unlock', requireSession(deps, 'full'), handleUnlock(deps));
  router.post('/password/change', requireSession(deps, 'full'), handlePasswordChange(deps));
  router.post('/recovery/request', handleRecoveryRequest(deps));
  router.post('/recovery/start', handleRecoveryStart(deps));
  router.post('/recovery/complete', handleRecoveryComplete(deps));
  router.post(
    '/device-reset/request',
    requireSession(deps, 'full'),
    handleDeviceResetRequest(deps),
  );
  router.post(
    '/device-reset/complete',
    requireSession(deps, 'full'),
    handleDeviceResetComplete(deps),
  );
  router.get('/me', requireSession(deps, 'any'), handleMe(deps));
  router.post('/terms', requireSession(deps, 'any'), handleAcceptTerms(deps));
  registerSessionRoutes(router, deps);
  router.post('/logout', requireSession(deps, 'any'), handleLogout(deps));

  return router;
}
