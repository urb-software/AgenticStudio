import { Injectable } from '@nestjs/common';
import { ApiTokenAuthenticator } from './api-tokens/api-token-authenticator.js';
import { claimsApiToken } from './bearer-token.js';
import type { HttpRequest } from './http-types.js';
import { SessionCookie } from './session-cookie.js';
import { SessionStore } from './session-store.js';

/**
 * Read-only view of operator sessions and of the API token a request carries: it can neither
 * create, extend nor delete a session, and revoke nothing.
 */
@Injectable()
export class OperatorSessionCheck {
  constructor(
    private readonly cookie: SessionCookie,
    private readonly sessions: SessionStore,
    private readonly apiTokens: ApiTokenAuthenticator,
  ) {}

  /** The session id the request's cookie carries, if any (never log it). */
  idOf(request: unknown): string | undefined {
    return this.cookie.read(request as HttpRequest);
  }

  /** Whether the session exists and is within its lifetime, without extending it. */
  isActive(sessionId: string): Promise<boolean> {
    return this.sessions.isActive(sessionId);
  }

  /** A name for the API token the request carries (not its value), or `undefined` for none. */
  apiTokenKeyOf(request: unknown): string | undefined {
    const authorization = (request as HttpRequest).headers.authorization;
    return claimsApiToken(authorization) ? this.apiTokens.slotKey(authorization) : undefined;
  }

  /** Whether the request's API token still works for `read`; false when it carries none. */
  isApiTokenActive(request: unknown): Promise<boolean> {
    return this.apiTokens.stillActive((request as HttpRequest).headers.authorization, 'read');
  }
}
