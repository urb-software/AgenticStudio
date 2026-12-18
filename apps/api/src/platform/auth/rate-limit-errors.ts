import { HttpException, HttpStatus } from '@nestjs/common';
import type { HttpResponse } from './http-types.js';

/** An authenticated token is over its rate limit; carries its id and display prefix only. */
export class ApiTokenRateLimitedError extends Error {
  constructor(
    readonly tokenId: string,
    readonly prefix: string,
    readonly retryAfterSeconds: number,
  ) {
    super('API token rate limit reached.');
  }
}

/** The counter could not be read: the caller must refuse the request, not let it through. */
export class RateLimitUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The API token rate limit counter is unavailable.', { cause });
  }
}

/** The one 429 of the login limit and the API token limit: `Retry-After` in whole seconds. */
export function tooManyRequests(
  response: HttpResponse,
  detail: string,
  retryAfterSeconds: number,
): HttpException {
  response.setHeader('Retry-After', String(retryAfterSeconds));
  return new HttpException(detail, HttpStatus.TOO_MANY_REQUESTS);
}
