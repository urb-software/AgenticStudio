export const STREAM_CALLERS = Symbol('STREAM_CALLERS');

/** The operator session or the API token behind a live log stream: it is bounded per caller. */
export interface StreamCallers {
  idOf(request: unknown): string | undefined;
  /** Does not extend the session. */
  isActive(sessionId: string): Promise<boolean>;
  /** The id of the API token the request was admitted with; `undefined` for no token. */
  apiTokenIdOf(request: unknown): string | undefined;
  /** Whether the request's API token is still valid (not revoked, not expired, switched on). */
  isApiTokenActive(request: unknown): Promise<boolean>;
}
