import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { bearerValue } from '../bearer-token.js';
import { Reach } from '../reach.js';
import type { DenialReason } from './audit/api-token-audit.js';
import { API_TOKEN_CLOCK, type Clock } from './api-token-clock.js';
import { isActive } from './api-token-status.js';
import {
  API_TOKEN_STORE,
  type ApiTokenScope,
  type ApiTokenStore,
  type StoredApiToken,
} from './api-token-store.js';
import { ApiTokenRateLimitedError } from '../rate-limit-errors.js';
import { ApiTokenRateLimiter } from './api-token-rate-limiter.js';
import { hashApiTokenValue } from './api-token-value.js';

/** A value as Studio issues it: `sat_` and 32 random bytes in base64url. */
const WELL_FORMED = /^sat_[A-Za-z0-9_-]{43}$/;

/** A token's last-used time moves at most this often. */
export const LAST_USED_INTERVAL_MS = 60_000;

/**
 * Whether a presented API token may call a route that needs `scope`: its Reach, or `null` for
 * every failure alike; never logs the value or its hash. An authenticated token over its rate
 * limit throws {@link ApiTokenRateLimitedError}, before its last use is recorded.
 */
@Injectable()
export class ApiTokenAuthenticator {
  constructor(
    @Inject(API_TOKEN_STORE) private readonly store: ApiTokenStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(API_TOKEN_CLOCK) private readonly clock: Clock,
    private readonly limiter: ApiTokenRateLimiter,
  ) {}

  async authenticate(
    authorization: string | undefined,
    scope: ApiTokenScope,
  ): Promise<Reach | null> {
    return (await this.admit(authorization, scope))?.reach ?? null;
  }

  /** Like {@link authenticate}, and also names the token, for the audit of what it does next. */
  async admit(
    authorization: string | undefined,
    scope: ApiTokenScope,
  ): Promise<{ reach: Reach; tokenId: string; prefix: string } | null> {
    const found = await this.find(authorization, scope);
    if (found === null) return null;
    const decision = await this.limiter.hit(found.token.id);
    if (!decision.allowed) {
      throw new ApiTokenRateLimitedError(
        found.token.id,
        found.token.prefix,
        decision.retryAfterSeconds,
      );
    }
    await this.store.touchLastUsed(found.token.id, found.now, LAST_USED_INTERVAL_MS);
    const { allProjects, projectIds } = found.token;
    return {
      reach: allProjects ? Reach.all() : Reach.listed(projectIds),
      tokenId: found.token.id,
      prefix: found.token.prefix,
    };
  }

  /**
   * Why a refused request was refused, for the audit only (the caller always gets the same 401):
   * the token's id, or `null` when no token matches, and the reason. `scope` is `undefined` on a
   * route not open to tokens. It neither counts against the rate limit nor touches last use.
   */
  async diagnose(
    authorization: string | undefined,
    scope: ApiTokenScope | undefined,
  ): Promise<{ tokenId: string | null; reason: DenialReason }> {
    if (!this.config.apiTokensEnabled) return { tokenId: null, reason: 'tokens_disabled' };
    const value = bearerValue(authorization);
    const token =
      value === undefined || !WELL_FORMED.test(value)
        ? null
        : await this.store.findByHash(hashApiTokenValue(value));
    if (token === null) return { tokenId: null, reason: 'unknown_token' };
    const { id: tokenId } = token;
    if (token.revokedAt !== null) return { tokenId, reason: 'revoked' };
    if (token.expiresAt.getTime() <= this.clock().getTime()) return { tokenId, reason: 'expired' };
    return { tokenId, reason: scope === undefined ? 'route_not_open' : 'missing_scope' };
  }

  /**
   * Whether the token still works, for a response that outlives its request (a live stream).
   * The same checks as {@link authenticate}, but it neither counts against the rate limit nor
   * moves the last-used time.
   */
  async stillActive(authorization: string | undefined, scope: ApiTokenScope): Promise<boolean> {
    return (await this.find(authorization, scope)) !== null;
  }

  /** The stored hash names the token; it stays in memory and is never logged. */
  slotKey(authorization: string | undefined): string | undefined {
    const value = bearerValue(authorization);
    return value === undefined ? undefined : hashApiTokenValue(value);
  }

  private async find(
    authorization: string | undefined,
    scope: ApiTokenScope,
  ): Promise<{ token: StoredApiToken; now: Date } | null> {
    if (!this.config.apiTokensEnabled) return null;
    const value = bearerValue(authorization);
    if (value === undefined || !WELL_FORMED.test(value)) return null;
    const token = await this.store.findByHash(hashApiTokenValue(value));
    const now = this.clock();
    if (token === null || !isActive(token, now) || token.scope !== scope) return null;
    return { token, now };
  }
}
