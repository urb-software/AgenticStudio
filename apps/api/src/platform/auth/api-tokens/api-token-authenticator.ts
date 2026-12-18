import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { bearerValue } from '../bearer-token.js';
import { Reach } from '../reach.js';
import { API_TOKEN_CLOCK, type Clock } from './api-token-clock.js';
import { isActive } from './api-token-status.js';
import { API_TOKEN_STORE, type ApiTokenScope, type ApiTokenStore } from './api-token-store.js';
import { ApiTokenRateLimiter } from './api-token-rate-limiter.js';
import { hashApiTokenValue } from './api-token-value.js';

/** A value as Studio issues it: `sat_` and 32 random bytes in base64url. */
const WELL_FORMED = /^sat_[A-Za-z0-9_-]{43}$/;

/** A token's last-used time moves at most this often. */
export const LAST_USED_INTERVAL_MS = 60_000;

/** An authenticated token is over its rate limit; carries only the display prefix. */
export class ApiTokenRateLimitedError extends Error {
  constructor(
    readonly prefix: string,
    readonly retryAfterSeconds: number,
  ) {
    super('API token rate limit reached.');
  }
}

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
    if (!this.config.apiTokensEnabled) return null;
    const value = bearerValue(authorization);
    if (value === undefined || !WELL_FORMED.test(value)) return null;
    const token = await this.store.findByHash(hashApiTokenValue(value));
    const now = this.clock();
    if (token === null || !isActive(token, now) || token.scope !== scope) return null;
    const decision = await this.limiter.hit(token.id);
    if (!decision.allowed) {
      throw new ApiTokenRateLimitedError(token.prefix, decision.retryAfterSeconds);
    }
    await this.store.touchLastUsed(token.id, now, LAST_USED_INTERVAL_MS);
    return token.allProjects ? Reach.all() : Reach.listed(token.projectIds);
  }
}
