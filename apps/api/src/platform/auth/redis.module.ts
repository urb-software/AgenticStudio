import { Module } from '@nestjs/common';
import { REDIS_CLIENT, redisClientProvider, RedisShutdown } from './redis.js';

/** The one Redis client of the API, shared by sessions, the login limiter and API token limits. */
@Module({
  providers: [redisClientProvider, RedisShutdown],
  exports: [REDIS_CLIENT],
})
export class RedisModule {}
