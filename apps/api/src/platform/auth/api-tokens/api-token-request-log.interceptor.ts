import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
} from '@nestjs/common';
import type { Observable } from 'rxjs';
import type { HttpRequest, HttpResponse } from '../http-types.js';

/**
 * Writes one info line for each API token request that is answered below 400, once the status is
 * known (a stream: when it opens). Only the display prefix, never the value, hash or headers.
 */
@Injectable()
export class ApiTokenRequestLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger('ApiTokenRequest');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const caller = http.getRequest<HttpRequest>().apiTokenCaller;
    if (caller !== undefined) {
      const response = http.getResponse<HttpResponse>();
      const writeHead = response.writeHead;
      let logged = false;
      response.writeHead = ((...args: Parameters<HttpResponse['writeHead']>) => {
        if (!logged) {
          logged = true;
          const status = typeof args[0] === 'number' ? args[0] : response.statusCode;
          if (status < 400) this.log(caller, status);
        }
        return writeHead.apply(response, args);
      }) as HttpResponse['writeHead'];
    }
    return next.handle();
  }

  private log(caller: NonNullable<HttpRequest['apiTokenCaller']>, status: number): void {
    const [method, ...pattern] = caller.origin.route.split(' ');
    this.logger.log(
      `API token request [token=${caller.prefix} method=${method} route=${pattern.join(' ')} status=${status} correlation=${caller.origin.correlationId}]`,
    );
  }
}
