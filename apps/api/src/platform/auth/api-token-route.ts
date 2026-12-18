import { SetMetadata } from '@nestjs/common';
import type { ApiTokenScope } from './api-tokens/api-token-store.js';

export const API_TOKEN_ROUTE_SCOPE = Symbol('API_TOKEN_ROUTE_SCOPE');

/**
 * Opts a route in to API tokens that hold `scope`. Without it a route refuses every API token
 * with the same 401 as any other failure. The operator session works on the route as before.
 */
export const ApiTokenRoute = (scope: ApiTokenScope) => SetMetadata(API_TOKEN_ROUTE_SCOPE, scope);
