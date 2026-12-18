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
   * Inserts the token unless `maxActive` tokens are already active (not revoked, not expired at
   * `now`) or an active token has the name (case aside). The checks and the insert are one
   * decision: two parallel calls cannot both pass.
   */
  createIfAllowed(token: NewApiToken, now: Date, maxActive: number): Promise<CreateOutcome>;

  /** Every token, newest first. */
  list(): Promise<StoredApiToken[]>;
}
