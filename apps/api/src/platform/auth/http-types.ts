import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Reach } from './reach.js';

/**
 * The Express request as auth uses it; `ip` honours the `trust proxy` setting (app.ts) and
 * `callerReach` is set by `SessionGuard` once the caller is authenticated.
 */
export type HttpRequest = IncomingMessage & { ip?: string; callerReach?: Reach };

export type HttpResponse = ServerResponse;
