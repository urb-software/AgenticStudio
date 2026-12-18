import { Inject, Injectable } from '@nestjs/common';
import { DATABASE_CLIENT, type DatabaseClient } from '../../../database/database.module.js';
import type {
  ApiTokenAuditStore,
  AuditCursor,
  AuditEntry,
  AuditResult,
  StoredAuditEntry,
} from './api-token-audit.js';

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

/** PostgreSQL adapter of {@link ApiTokenAuditStore}: the `api_token_audit` table only. */
@Injectable()
export class PrismaApiTokenAuditStore implements ApiTokenAuditStore {
  constructor(@Inject(DATABASE_CLIENT) private readonly db: DatabaseClient) {}

  async append(entry: AuditEntry): Promise<void> {
    await this.db.apiTokenAudit.create({ data: toAuditData(entry) });
  }

  async history(tokenId: string, limit: number, after?: AuditCursor): Promise<StoredAuditEntry[]> {
    const rows = await this.db.apiTokenAudit.findMany({
      where: {
        tokenId,
        ...(after === undefined
          ? {}
          : {
              OR: [
                { occurredAt: { lt: after.occurredAt } },
                { occurredAt: after.occurredAt, id: { lt: after.id } },
              ],
            }),
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return rows.map((row) => ({ ...row, result: row.result as AuditResult }));
  }

  async deleteOlderThan(cutoff: Date, limit: number): Promise<number> {
    return this.db.$executeRaw`
      DELETE FROM api_token_audit WHERE id IN (
        SELECT id FROM api_token_audit WHERE occurred_at < ${cutoff} ORDER BY occurred_at LIMIT ${limit}
      )`;
  }
}
