import { describe, expect, it } from 'vitest';
import { ApiTokenRateLimiter } from '../api-token-rate-limiter.js';
import { RateLimitUnavailableError } from '../../rate-limit-errors.js';
import { API_TOKEN_RATE_LIMIT } from '../api-token-limits.js';
import { FakeRedis } from './fake-redis.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function setup() {
  const redis = new FakeRedis();
  return { redis, limiter: new ApiTokenRateLimiter(redis.asRedis()) };
}

describe('ApiTokenRateLimiter', () => {
  it('allows 120 requests a minute and refuses the 121st', async () => {
    const { limiter } = setup();
    expect(API_TOKEN_RATE_LIMIT).toEqual({ maxRequests: 120, windowMs: 60_000 });

    for (let i = 0; i < 120; i += 1) {
      expect(await limiter.hit(A)).toEqual({ allowed: true });
    }

    expect(await limiter.hit(A)).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });

  it('answers Retry-After in whole seconds until the window ends, at least one', async () => {
    const { limiter, redis } = setup();
    for (let i = 0; i < 120; i += 1) await limiter.hit(A);

    redis.now = 20_500;
    expect(await limiter.hit(A)).toEqual({ allowed: false, retryAfterSeconds: 40 });
    redis.now = 59_999;
    expect(await limiter.hit(A)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('starts a fresh window once the old one has ended', async () => {
    const { limiter, redis } = setup();
    for (let i = 0; i < 121; i += 1) await limiter.hit(A);

    redis.now = 60_000;

    expect(await limiter.hit(A)).toEqual({ allowed: true });
  });

  it('counts each token on its own', async () => {
    const { limiter } = setup();
    for (let i = 0; i < 121; i += 1) await limiter.hit(A);

    expect(await limiter.hit(A)).toMatchObject({ allowed: false });
    expect(await limiter.hit(B)).toEqual({ allowed: true });
  });

  it('keys the counter by the token id, never by a value or a hash', async () => {
    const { limiter, redis } = setup();
    await limiter.hit(A);

    expect(redis.keys()).toEqual([`studio:api-token-rate:${A}`]);
  });

  it('fails closed when Redis is unavailable', async () => {
    const { limiter, redis } = setup();
    redis.down = true;

    await expect(limiter.hit(A)).rejects.toBeInstanceOf(RateLimitUnavailableError);
  });
});
