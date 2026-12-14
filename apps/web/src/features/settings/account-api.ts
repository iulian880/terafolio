import {
  AuditListResponseSchema,
  RevokeOthersResponseSchema,
  SessionsListResponseSchema,
  type AuditEvent,
  type SessionInfo,
} from '@dc/shared';
import { api, submit } from '../../api/client';

export async function listSessions(): Promise<SessionInfo[]> {
  return (await api.get('/auth/sessions', SessionsListResponseSchema)).sessions;
}

export async function revokeSession(id: string): Promise<void> {
  await submit(`/auth/sessions/${encodeURIComponent(id)}/revoke`);
}

export async function revokeOtherSessions(): Promise<number> {
  return (await api.post('/auth/sessions/revoke-others', {}, RevokeOthersResponseSchema)).revoked;
}

export async function listAudit(): Promise<AuditEvent[]> {
  return (await api.get('/audit', AuditListResponseSchema)).events;
}
