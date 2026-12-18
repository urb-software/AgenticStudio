import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { RedisModule } from '../redis.module.js';
import { API_TOKEN_CLOCK } from './api-token-clock.js';
import { ApiTokenAuthenticator } from './api-token-authenticator.js';
import { ApiTokenRateLimiter } from './api-token-rate-limiter.js';
import { API_TOKEN_STORE } from './api-token-store.js';
import { PrismaApiTokenStore } from './prisma-api-token-store.js';

/**
 * Where API tokens are kept and checked, shared by the global guard (`AuthModule`) and the
 * management endpoints (`ApiTokensModule`). It needs no business module.
 */
@Module({
  imports: [DatabaseModule, RedisModule],
  providers: [
    { provide: API_TOKEN_STORE, useClass: PrismaApiTokenStore },
    { provide: API_TOKEN_CLOCK, useValue: () => new Date() },
    ApiTokenRateLimiter,
    ApiTokenAuthenticator,
  ],
  exports: [API_TOKEN_STORE, API_TOKEN_CLOCK, ApiTokenAuthenticator],
})
export class ApiTokenAccessModule {}
