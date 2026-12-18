import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../redis.js';
import { API_TOKEN_RATE_LIMIT } from './api-token-limits.js';

// One round trip: count the request, start the window on the first one, answer the time left.
const HIT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if count == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** The counter could not be read: the caller must refuse the request, not let it through. */
export class RateLimitUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The API token rate limit counter is unavailable.', { cause });
  }
}

/** Requests per API token in a fixed window, counted in Redis by token id and surviving restarts. */
@Injectable()
export class ApiTokenRateLimiter {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async hit(tokenId: string): Promise<RateLimitDecision> {
    const { maxRequests, windowMs } = API_TOKEN_RATE_LIMIT;
    let reply: unknown;
    try {
      reply = await this.redis.eval(HIT, 1, `studio:api-token-rate:${tokenId}`, windowMs);
    } catch (error) {
      throw new RateLimitUnavailableError(error);
    }
    const [count, ttlMs] = (reply as [number, number]).map(Number) as [number, number];
    return count <= maxRequests
      ? { allowed: true }
      : { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)) };
  }
}
