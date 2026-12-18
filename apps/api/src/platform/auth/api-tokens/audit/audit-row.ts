import { type AuditEntry, type AuditOrigin, OPERATOR_ACTOR } from './api-token-audit.js';

/** The row a lifecycle change writes in its own transaction. */
export function lifecycleEntry(
  action: string,
  tokenId: string,
  origin: AuditOrigin,
  now: Date,
): AuditEntry {
  return {
    ...origin,
    occurredAt: now,
    actor: OPERATOR_ACTOR,
    tokenId,
    action,
    projectId: null,
    result: 'ok',
    reason: null,
  };
}

/** The columns of an audit row, as Prisma writes them. */
export function toAuditData(entry: AuditEntry) {
  return {
    occurredAt: entry.occurredAt,
    actor: entry.actor,
    tokenId: entry.tokenId,
    action: entry.action,
    projectId: entry.projectId,
    result: entry.result,
    reason: entry.reason,
    ip: entry.ip,
    correlationId: entry.correlationId,
    route: entry.route,
  };
}
