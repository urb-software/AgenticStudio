import { randomUUID } from 'node:crypto';
import type { HttpRequest } from '../../http-types.js';
import type { AuditOrigin } from './api-token-audit.js';

/**
 * Where a request came from, for the audit. The correlation id is set once per request and is the
 * one the problem answer carries. The route is the pattern Nest matched, never the raw URL.
 */
export function auditOriginOf(request: HttpRequest): AuditOrigin {
  request.correlationId ??= randomUUID();
  const pattern = typeof request.route?.path === 'string' ? request.route.path : 'unmatched';
  return {
    ip: (request.ip ?? request.socket.remoteAddress ?? 'unknown').slice(0, 64),
    correlationId: request.correlationId,
    route: `${request.method ?? 'UNKNOWN'} ${pattern}`.slice(0, 200),
  };
}
