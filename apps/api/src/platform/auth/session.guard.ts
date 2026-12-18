import {
  type CanActivate,
  type ExecutionContext,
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
import { ApiTokenAuthenticator } from './api-tokens/api-token-authenticator.js';
import { ApiTokenDenials } from './api-tokens/audit/api-token-denials.js';
import { auditOriginOf } from './api-tokens/audit/audit-origin.js';
import type { ApiTokenScope } from './api-tokens/api-token-store.js';
import { claimsApiToken, verifyBearerToken } from './bearer-token.js';
import { IS_CONTROLLER_ROUTE } from './controller-route.js';
import type { HttpRequest, HttpResponse } from './http-types.js';
import {
  ApiTokenRateLimitedError,
  RateLimitUnavailableError,
  tooManyRequests,
} from './rate-limit-errors.js';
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
    private readonly denials: ApiTokenDenials,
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
      const admitted = await this.authenticateToken(context, request, scope);
      if (admitted !== null) {
        request.callerReach = admitted.reach;
        request.apiTokenCaller = {
          tokenId: admitted.tokenId,
          prefix: admitted.prefix,
          reachesAll: admitted.reach.limitToProjects() === null,
          origin: auditOriginOf(request),
        };
        return true;
      }
    }
    // A cookie beside a token is one refused identity, not a token's denial: nothing to record.
    if (sessionId === undefined) await this.recordRefusal(request, scope);
    throw new UnauthorizedException(NOT_AUTHENTICATED);
  }

  /** Why the token was refused, recorded for the audit; a failure there never changes the 401. */
  private recordRefusal(request: HttpRequest, scope: ApiTokenScope | undefined): Promise<void> {
    const authorization = request.headers.authorization;
    return this.denials.record(
      () => this.apiTokens.diagnose(authorization, scope),
      auditOriginOf(request),
    );
  }

  /** The token's reach and id, or `null`; over the rate limit is a 429, an unreadable counter a 503. */
  private async authenticateToken(
    context: ExecutionContext,
    request: HttpRequest,
    scope: ApiTokenScope,
  ): Promise<{ reach: Reach; tokenId: string; prefix: string } | null> {
    try {
      return await this.apiTokens.admit(request.headers.authorization, scope);
    } catch (error) {
      if (error instanceof ApiTokenRateLimitedError) {
        const origin = auditOriginOf(request);
        this.logger.warn(
          `API token rate limit reached [token=${error.prefix} route=${origin.route}]`,
        );
        await this.denials.record({ tokenId: error.tokenId, reason: 'rate_limited' }, origin);
        throw tooManyRequests(
          context.switchToHttp().getResponse<HttpResponse>(),
          'Too many requests. Try again later.',
          error.retryAfterSeconds,
        );
      }
      if (error instanceof RateLimitUnavailableError) {
        this.logger.error('API token rate limit counter unavailable; request refused', error.cause);
        throw serviceUnavailable();
      }
      throw error;
    }
  }

  private async requireToken(expected: KeyObject | null, request: HttpRequest): Promise<true> {
    if (verifyBearerToken(expected, request.headers.authorization)) return true;
    // An API token on a route that takes only its own token is a token denial too.
    if (claimsApiToken(request.headers.authorization)) await this.recordRefusal(request, undefined);
    throw new UnauthorizedException(NOT_AUTHENTICATED);
  }
}
