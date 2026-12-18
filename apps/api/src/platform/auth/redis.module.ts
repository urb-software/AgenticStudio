import { Module } from '@nestjs/common';
import { REDIS_CLIENT, redisClientProvider, RedisShutdown } from './redis.js';

/**
 * The Redis client of sessions, the login limiter and API token limits. The job queue opens its
 * own connections.
 */
@Module({
  providers: [redisClientProvider, RedisShutdown],
  exports: [REDIS_CLIENT],
})
export class RedisModule {}
