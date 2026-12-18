export const OPERATOR_SESSIONS = Symbol('OPERATOR_SESSIONS');

/** Live log streams are bounded per session or API token and end with it. */
export interface OperatorSessions {
  idOf(request: unknown): string | undefined;
  /** Does not extend the session. */
  isActive(sessionId: string): Promise<boolean>;
  /** A name for the API token the request carries, never its value; `undefined` for no token. */
  apiTokenKeyOf(request: unknown): string | undefined;
  /** Whether the request's API token is still valid (not revoked, not expired, switched on). */
  isApiTokenActive(request: unknown): Promise<boolean>;
}
