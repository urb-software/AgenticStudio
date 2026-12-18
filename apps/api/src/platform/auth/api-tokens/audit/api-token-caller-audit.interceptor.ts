import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, from, mergeMap, type Observable, throwError } from 'rxjs';
import type { HttpRequest } from '../../http-types.js';
import type { DenialReason } from './api-token-audit.js';
import { ApiTokenDenials } from './api-token-denials.js';

/**
 * Records the refusals the guard cannot see: a 404 for a token with a listed reach (identical to
 * a missing resource, so both are recorded) and a 429 for too many live streams.
 */
@Injectable()
export class ApiTokenCallerAuditInterceptor implements NestInterceptor {
  constructor(private readonly denials: ApiTokenDenials) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const caller = context.switchToHttp().getRequest<HttpRequest>().apiTokenCaller;
    if (caller === undefined) return next.handle();
    return next.handle().pipe(
      catchError((error: unknown) => {
        const status = error instanceof HttpException ? error.getStatus() : 0;
        const reason: DenialReason | undefined =
          status === HttpStatus.NOT_FOUND && !caller.reachesAll
            ? 'not_found_or_outside_reach'
            : status === HttpStatus.TOO_MANY_REQUESTS
              ? 'too_many_streams'
              : undefined;
        if (reason === undefined) return throwError(() => error);
        return from(this.denials.record({ tokenId: caller.tokenId, reason }, caller.origin)).pipe(
          mergeMap(() => throwError(() => error)),
        );
      }),
    );
  }
}
