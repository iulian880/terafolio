import { Hono } from 'hono';
import type { AppDeps } from '../app.js';
import { handleRegenerateBackupCodes } from './backup-codes.js';
import { handleLogin } from './login.js';
import { handleLogout, handleMe } from './me.js';
import { handlePrelogin } from './prelogin.js';
import { handleRegister } from './register.js';
import { type AppEnv, requireSession } from './session.js';
import { handleTotpConfirm, handleTotpSetup } from './totp.js';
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
  router.post('/login', handleLogin(deps));
  router.post('/unlock', requireSession(deps, 'full'), handleUnlock(deps));
  router.get('/me', requireSession(deps, 'any'), handleMe(deps));
  router.post('/logout', requireSession(deps, 'any'), handleLogout(deps));

  return router;
}
