import {
  AuditListResponseSchema,
  AdminAccess,
  Experiments,
  FeedbackAvailability,
  type FeedbackVote,
  RevokeOthersResponseSchema,
  SessionsListResponseSchema,
  SiteReport,
  OnlineReport,
  OnlineAccounts,
  RegisteredAccounts,
  type RegisteredQuery,
  type AuditEvent,
  type SessionInfo,
} from '@terafolio/shared';
import { api, ApiError, submit } from '../../api/client';

/**
 * A revoked or expired session must sign the device out at once, as the sync engine does,
 * instead of leaving the decrypted workspace open with a load error.
 */
async function signedIn<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ApiError && error.code === 'unauthorized') {
      globalThis.window?.dispatchEvent(new Event('tf-unauthorized'));
    }
    throw error;
  }
}

export async function listSessions(): Promise<SessionInfo[]> {
  return signedIn(
    async () => (await api.get('/auth/sessions', SessionsListResponseSchema)).sessions,
  );
}

export async function revokeSession(id: string): Promise<void> {
  await signedIn(() => submit(`/auth/sessions/${encodeURIComponent(id)}/revoke`));
}

export async function revokeOtherSessions(): Promise<number> {
  return signedIn(
    async () =>
      (await api.post('/auth/sessions/revoke-others', {}, RevokeOthersResponseSchema)).revoked,
  );
}

export async function listAudit(): Promise<AuditEvent[]> {
  return signedIn(async () => (await api.get('/audit', AuditListResponseSchema)).events);
}
export function getSiteReport() {
  return signedIn(() => api.get('/analytics', SiteReport));
}
export function getAdminAccess() {
  return signedIn(() => api.get('/admin/access', AdminAccess));
}
export function setExperiments(input: Experiments) {
  return signedIn(() => api.post('/admin/experiments', input, Experiments));
}
export function getFeedbackAvailability() {
  return signedIn(() => api.get('/feedback', FeedbackAvailability));
}
export function voteFeedback(input: FeedbackVote) {
  return signedIn(() => submit('/feedback', input));
}
export function verifyAdminAccess(factor: { totp: string } | { backupCode: string }) {
  return signedIn(() => api.post('/admin/access', factor, AdminAccess));
}
export function getOnlineReport() {
  return signedIn(() => api.get('/analytics/live', OnlineReport));
}
export function getOnlineAccounts() {
  return signedIn(() => api.get('/admin/online-accounts', OnlineAccounts));
}
export function getRegisteredAccounts(input: RegisteredQuery) {
  return signedIn(() => api.post('/admin/registered-accounts', input, RegisteredAccounts));
}
