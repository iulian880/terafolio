import type { CalendarCommand, CalendarReply } from '@terafolio/shared';

export class ProviderError extends Error {
  constructor(
    public readonly reason: 'auth' | 'conflict' | 'limit' | 'missing' | 'unavailable' | 'invalid',
  ) {
    super(reason);
  }
}
export type GoogleConfig = { clientId: string; clientSecret: string; redirectUri: string };
export type GoogleCommand = Extract<CalendarCommand, { provider: 'google' }>;
export type AppleCommand = Extract<CalendarCommand, { provider: 'apple' }>;
export type ProviderResponse = CalendarReply;
