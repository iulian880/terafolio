import type { ErrorCode } from '@dc/shared';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    public readonly retryAfterSec?: number,
  ) {
    super(code);
    this.name = 'HttpError';
  }
}
