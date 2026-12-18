import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AuditOrigin } from './api-tokens/audit/api-token-audit.js';
import type { Reach } from './reach.js';

/** The API token a request was admitted with, for the audit of how that request ends. */
export interface ApiTokenCaller {
  tokenId: string;
  /** The first characters of the value, as the Tokens screen shows them. */
  prefix: string;
  /** True when the token reaches every Project. */
  reachesAll: boolean;
  origin: AuditOrigin;
}

/**
 * The Express request as auth uses it; `ip` honours the `trust proxy` setting (app.ts),
 * `callerReach` and `apiTokenCaller` are set by `SessionGuard` once the caller is authenticated,
 * and `correlationId` is the id of the audit rows and of the problem answer.
 */
export type HttpRequest = IncomingMessage & {
  ip?: string;
  callerReach?: Reach;
  apiTokenCaller?: ApiTokenCaller;
  correlationId?: string;
  route?: { path?: unknown };
};

export type HttpResponse = ServerResponse;
