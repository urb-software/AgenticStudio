import { Inject, Injectable } from '@nestjs/common';
import { OPERATOR_SESSIONS, type OperatorSessions } from '../../ports/operator-sessions.js';
import { RUN_LOG_SETTINGS, type RunLogSettings } from '../../ports/run-log-settings.js';

/** Streams open at once with one API token. Counted in this process: one API instance. */
export const STREAMS_PER_API_TOKEN = 5;

/** Who holds a live stream: what its slots are counted under and whether it may go on. */
export interface StreamCaller {
  /** Names the session or the API token; never holds a credential value. */
  key: string;
  /** The most streams this caller may hold open at once. */
  limit: number;
  /** Whether the session or API token is still valid; read-only, extends nothing. */
  isActive(): Promise<boolean>;
}

/**
 * Checked every {@link checkIntervalMs}, so a logout, expiry or revocation ends a live stream.
 * Read-only: it can neither create, extend nor delete a session, nor revoke a token.
 */
@Injectable()
export class StreamSession {
  constructor(
    @Inject(OPERATOR_SESSIONS) private readonly sessions: OperatorSessions,
    @Inject(RUN_LOG_SETTINGS) private readonly settings: RunLogSettings,
  ) {}

  get checkIntervalMs(): number {
    return this.settings.keepAliveMs;
  }

  /** The caller the global guard admitted; one with neither a token nor a session is never active. */
  callerOf(request: unknown): StreamCaller {
    const tokenKey = this.sessions.apiTokenKeyOf(request);
    if (tokenKey !== undefined) {
      return {
        key: `api-token:${tokenKey}`,
        limit: STREAMS_PER_API_TOKEN,
        isActive: () => this.sessions.isApiTokenActive(request),
      };
    }
    const sessionId = this.sessions.idOf(request);
    return {
      key: `session:${sessionId ?? ''}`,
      limit: this.settings.streamsPerSession,
      isActive: () =>
        sessionId === undefined ? Promise.resolve(false) : this.sessions.isActive(sessionId),
    };
  }
}
