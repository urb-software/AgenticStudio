export const API_TOKEN_STORE = Symbol('API_TOKEN_STORE');

/** The only scope of an API token for now. */
export type ApiTokenScope = 'read';

export interface NewApiToken {
  name: string;
  /** The first 8 characters of the value. */
  prefix: string;
  /** SHA-256 of the value, hex. */
  tokenHash: string;
  scope: ApiTokenScope;
  allProjects: boolean;
  /** Empty exactly when `allProjects`. */
  projectIds: string[];
  expiresAt: Date;
}

export interface StoredApiToken extends NewApiToken {
  id: string;
  createdAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
}

export type CreateOutcome =
  | { status: 'created'; token: StoredApiToken }
  | { status: 'limit_reached' }
  | { status: 'name_taken' };

/** Where API tokens are kept. Never holds a token value. */
export interface ApiTokenStore {
  /**
   * Inserts the token unless `maxActive` tokens are active at `now` or an active token has the
   * name (case aside). The checks and the insert are one decision.
   */
  createIfAllowed(token: NewApiToken, now: Date, maxActive: number): Promise<CreateOutcome>;

  /** Every token, newest first. */
  list(): Promise<StoredApiToken[]>;

  /** The token whose value hashes to `tokenHash` (hex), revoked or expired ones included. */
  findByHash(tokenHash: string): Promise<StoredApiToken | null>;

  /**
   * Sets the token's last-used time to `now` unless it was set less than `minIntervalMs` before:
   * one conditional statement, so a busy token costs at most one write per interval.
   */
  touchLastUsed(id: string, now: Date, minIntervalMs: number): Promise<void>;

  /**
   * Sets `revokedAt` to `now` when the token is active at `now`; otherwise changes nothing.
   * Returns the token as it is afterwards, or `undefined` for an unknown id.
   */
  revoke(id: string, now: Date): Promise<StoredApiToken | undefined>;

  /** Revokes every token active at `now` with that one time; returns how many. */
  revokeAllActive(now: Date): Promise<number>;
}
