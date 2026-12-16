import { HttpError } from '../errors.js';
import { Hono } from 'hono';
import { createHmac } from 'node:crypto';
import { getCookie } from 'hono/cookie';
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
import { type AppEnv, requireSession, SESSION_COOKIE, getSession } from './session.js';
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
  // Only for the opt-in device shortcut. This is neither the cookie nor its database hash.
  // It is useless without the browser's independent, non-exportable local key.
  router.post('/unlock/device', requireSession(deps, 'full'), (c) => {
    const userId = getSession(c).userId;
    const cookie = getCookie(c, SESSION_COOKIE);
    if (!cookie) throw new HttpError(401, 'unauthorized');
    const salt = createHmac('sha256', cookie)
      .update('dc/v1/device-unlock/' + userId)
      .digest('base64url');
    c.header('Cache-Control', 'no-store');
    return c.json({ userId, salt });
  });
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
