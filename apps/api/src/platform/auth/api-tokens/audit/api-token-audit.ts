export const API_TOKEN_AUDIT_STORE = Symbol('API_TOKEN_AUDIT_STORE');

/** Rows older than this are deleted by the daily clean-up. */
export const AUDIT_RETENTION_DAYS = 90;

/** Rows per history page unless the caller asks for fewer or more, and the most it may ask. */
export const HISTORY_PAGE_SIZE = 50;
export const HISTORY_PAGE_MAX = 100;

/** Rows the clean-up deletes per statement. */
export const AUDIT_CLEANUP_BATCH = 1000;

/** Denied-request rows kept per client address (see `clientIpLimitKey`) per minute. */
export const DENIED_AUDIT_RATE = { maxRows: 60, windowMs: 60_000 } as const;

/** Where a request came from, as recorded: never the raw URL, a query or a credential. */
export interface AuditOrigin {
  ip: string;
  correlationId: string;
  /** Method and route pattern, e.g. `POST /api/api-tokens/:id/revoke`. */
  route: string;
}

/**
 * Why a request with an API token was refused. `not_found_or_outside_reach` is only read: older
 * rows hold it, new ones say `outside_reach`.
 */
export const DENIAL_REASONS = [
  'unknown_token',
  'tokens_disabled',
  'revoked',
  'expired',
  'missing_scope',
  'route_not_open',
  'rate_limited',
  'outside_reach',
  'not_found_or_outside_reach',
  'too_many_streams',
] as const;

export type DenialReason = (typeof DENIAL_REASONS)[number];

/** The actor of every row for now; a later scope adds `operator via token`. */
export const OPERATOR_ACTOR = 'operator';

/** A UUID in text form, as ids reach the API. */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AuditResult = 'ok' | 'denied';

/** One audit row. Holds no token value, no hash and no part of either. */
export interface AuditEntry extends AuditOrigin {
  occurredAt: Date;
  /** `operator`, or later `operator via token`. */
  actor: string;
  /** Null for a request whose token is unknown. */
  tokenId: string | null;
  /** An open set of strings: `token.created`, `token.revoked`, `token.revoke_all`, `request.denied`. */
  action: string;
  projectId: string | null;
  result: AuditResult;
  reason: DenialReason | null;
}

export interface StoredAuditEntry extends AuditEntry {
  id: string;
}

/** Where a page of history ends: the last row it showed. */
export interface AuditCursor {
  occurredAt: Date;
  id: string;
}

/** Append-only: there is no update, and the only delete is the age-based clean-up. */
export interface ApiTokenAuditStore {
  append(entry: AuditEntry): Promise<void>;

  /** The token's rows, newest first, after `after` if given; at most `limit`. */
  history(tokenId: string, limit: number, after?: AuditCursor): Promise<StoredAuditEntry[]>;

  /** Deletes at most `limit` rows with `occurredAt` before `cutoff`; returns how many. */
  deleteOlderThan(cutoff: Date, limit: number): Promise<number>;
}
