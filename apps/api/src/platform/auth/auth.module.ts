import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ApiTokenAccessModule } from './api-tokens/api-token-access.module.js';
import { ApiTokenCallerAuditInterceptor } from './api-tokens/audit/api-token-caller-audit.interceptor.js';
import { ApiTokenRequestLogInterceptor } from './api-tokens/api-token-request-log.interceptor.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginRateLimiter } from './login-rate-limiter.js';
import { MutationOriginGuard } from './mutation-origin.guard.js';
import { OperatorSessionCheck } from './operator-session-check.js';
import { RedisModule } from './redis.module.js';
import { SessionCookie } from './session-cookie.js';
import { SessionStore } from './session-store.js';
import { SessionGuard } from './session.guard.js';

/**
 * Operator login/session/logout, plus the global guards, which run in this order: the
 * mutation-origin check, then the deny-by-default check of the session or API token.
 */
@Module({
  imports: [ApiTokenAccessModule, RedisModule],
  controllers: [AuthController],
  providers: [
    SessionStore,
    LoginRateLimiter,
    SessionCookie,
    AuthService,
    OperatorSessionCheck,
    { provide: APP_GUARD, useClass: MutationOriginGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_INTERCEPTOR, useClass: ApiTokenCallerAuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ApiTokenRequestLogInterceptor },
  ],
  // Read-only, so a long-lived response can notice logout or expiry; never the session store.
  exports: [OperatorSessionCheck],
})
export class AuthModule {}
