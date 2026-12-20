import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, from, mergeMap, Observable, throwError } from 'rxjs';
import type { HttpRequest } from '../../http-types.js';
import { type ReachMark, trackReachDenials } from '../../reach-denials.js';
import { type Denial, ApiTokenDenials } from './api-token-denials.js';

/**
 * Records the refusals the guard cannot see: a 404 that business code marked as outside the
 * token's reach (a genuine not-found is not a denial) and a 429 for too many live streams.
 */
@Injectable()
export class ApiTokenCallerAuditInterceptor implements NestInterceptor {
  constructor(private readonly denials: ApiTokenDenials) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const caller = context.switchToHttp().getRequest<HttpRequest>().apiTokenCaller;
    if (caller === undefined) return next.handle();
    const mark: ReachMark = {};
    const tracked = new Observable<unknown>((subscriber) =>
      trackReachDenials(mark, () => next.handle().subscribe(subscriber)),
    );
    return tracked.pipe(
      catchError((error: unknown) => {
        const status = error instanceof HttpException ? error.getStatus() : 0;
        const denial: Denial | undefined =
          status === HttpStatus.NOT_FOUND && mark.deniedProjectId !== undefined
            ? { tokenId: caller.tokenId, reason: 'outside_reach', projectId: mark.deniedProjectId }
            : status === HttpStatus.TOO_MANY_REQUESTS
              ? { tokenId: caller.tokenId, reason: 'too_many_streams' }
              : undefined;
        if (denial === undefined) return throwError(() => error);
        return from(this.denials.record(denial, caller.origin)).pipe(
          mergeMap(() => throwError(() => error)),
        );
      }),
    );
  }
}
