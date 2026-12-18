import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { KeyObject } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { serviceUnavailable } from '../http/problem-details.js';
import { API_TOKEN_ROUTE_SCOPE } from './api-token-route.js';
import {
  ApiTokenAuthenticator,
  ApiTokenRateLimitedError,
} from './api-tokens/api-token-authenticator.js';
import { RateLimitUnavailableError } from './api-tokens/api-token-rate-limiter.js';
import type { ApiTokenScope } from './api-tokens/api-token-store.js';
import { claimsApiToken, verifyBearerToken } from './bearer-token.js';
import { IS_CONTROLLER_ROUTE } from './controller-route.js';
import type { HttpRequest, HttpResponse } from './http-types.js';
import { IS_PUBLIC } from './public.decorator.js';
import { Reach } from './reach.js';
import { SessionCookie } from './session-cookie.js';
import { SessionStore } from './session-store.js';
import { IS_WORKER_ROUTE } from './worker-route.js';

/** The one 401 detail, so no failure reveals why authentication failed. */
export const NOT_AUTHENTICATED = 'Not authenticated.';

/**
 * Denies every route unless marked {@link Public}. Worker and controller routes take their own
 * token only. An API token works only on a route marked `ApiTokenRoute`, never beside a cookie.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  private readonly logger = new Logger(SessionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly cookie: SessionCookie,
    private readonly sessions: SessionStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly apiTokens: ApiTokenAuthenticator,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const request = context.switchToHttp().getRequest<HttpRequest>();
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_WORKER_ROUTE, targets)) {
      return this.requireToken(this.config.workerToken, request);
    }
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_CONTROLLER_ROUTE, targets)) {
      return this.requireToken(this.config.controllerToken, request);
    }
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets);
    if (isPublic) {
      return true;
    }
    const sessionId = this.cookie.read(request);
    if (claimsApiToken(request.headers.authorization)) {
      const scope = this.reflector.getAllAndOverride<ApiTokenScope | undefined>(
        API_TOKEN_ROUTE_SCOPE,
        targets,
      );
      return this.requireApiToken(context, request, sessionId, scope);
    }
    if (sessionId && (await this.sessions.touch(sessionId))) {
      request.callerReach = Reach.all();
      return true;
    }
    throw new UnauthorizedException(NOT_AUTHENTICATED);
  }

  /** One identity per request: a cookie beside an API token, or a route without a scope, is refused. */
  private async requireApiToken(
    context: ExecutionContext,
    request: HttpRequest,
    sessionId: string | undefined,
    scope: ApiTokenScope | undefined,
  ): Promise<true> {
    if (sessionId === undefined && scope !== undefined) {
      const reach = await this.authenticateToken(context, request, scope);
      if (reach !== null) {
        request.callerReach = reach;
        return true;
      }
    }
    throw new UnauthorizedException(NOT_AUTHENTICATED);
  }

  /** The token's reach, or `null`; over the rate limit is a 429, an unreadable counter a 503. */
  private async authenticateToken(
    context: ExecutionContext,
    request: HttpRequest,
    scope: ApiTokenScope,
  ): Promise<Reach | null> {
    try {
      return await this.apiTokens.authenticate(request.headers.authorization, scope);
    } catch (error) {
      if (error instanceof ApiTokenRateLimitedError) {
        const route = `${request.method ?? ''} ${request.url?.split('?')[0] ?? ''}`.trim();
        this.logger.warn(`API token rate limit reached [token=${error.prefix} route=${route}]`);
        context
          .switchToHttp()
          .getResponse<HttpResponse>()
          .setHeader('Retry-After', String(error.retryAfterSeconds));
        throw new HttpException(
          'Too many requests. Try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (error instanceof RateLimitUnavailableError) {
        this.logger.error('API token rate limit counter unavailable; request refused', error.cause);
        throw serviceUnavailable();
      }
      throw error;
    }
  }

  private requireToken(expected: KeyObject | null, request: HttpRequest): true {
    if (verifyBearerToken(expected, request.headers.authorization)) return true;
    throw new UnauthorizedException(NOT_AUTHENTICATED);
  }
}
