import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { HttpRequest } from './http-types.js';
import { Reach } from './reach.js';

/** The {@link Reach} of the request's caller; none when no guard recorded one. */
export const CallerReach = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Reach =>
    context.switchToHttp().getRequest<HttpRequest>().callerReach ?? Reach.none(),
);
