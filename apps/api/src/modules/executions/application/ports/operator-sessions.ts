export const OPERATOR_SESSIONS = Symbol('OPERATOR_SESSIONS');

/**
 * The operator session and the API token behind a live log stream, which is bounded per caller
 * and ends with it (the name predates API tokens).
 */
export interface OperatorSessions {
  idOf(request: unknown): string | undefined;
  /** Does not extend the session. */
  isActive(sessionId: string): Promise<boolean>;
  /** A name for the API token the request carries, never its value; `undefined` for no token. */
  apiTokenKeyOf(request: unknown): string | undefined;
  /** Whether the request's API token is still valid (not revoked, not expired, switched on). */
  isApiTokenActive(request: unknown): Promise<boolean>;
}
