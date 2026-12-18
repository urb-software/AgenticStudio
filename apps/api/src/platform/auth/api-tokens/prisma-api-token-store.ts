import { Inject, Injectable } from '@nestjs/common';
import { DATABASE_CLIENT, type DatabaseClient } from '../../database/database.module.js';
import type {
  ApiTokenStore,
  CreateOutcome,
  NewApiToken,
  StoredApiToken,
} from './api-token-store.js';

/** A transaction-scoped advisory lock serialises the creates. */
const CREATE_LOCK = 'studio.api-tokens.create';

interface Row {
  id: string;
  name: string;
  prefix: string;
  tokenHash: string;
  scope: string;
  allProjects: boolean;
  projectIds: string[];
  expiresAt: Date;
  createdAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
}

function toStored(row: Row): StoredApiToken {
  return { ...row, scope: 'read' };
}

/** PostgreSQL adapter of {@link ApiTokenStore}: the `api_tokens` table only. */
@Injectable()
export class PrismaApiTokenStore implements ApiTokenStore {
  constructor(@Inject(DATABASE_CLIENT) private readonly db: DatabaseClient) {}

  async createIfAllowed(token: NewApiToken, now: Date, maxActive: number): Promise<CreateOutcome> {
    return this.db.$transaction(async (tx): Promise<CreateOutcome> => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${CREATE_LOCK}))`;
      const active = { revokedAt: null, expiresAt: { gt: now } };
      if ((await tx.apiToken.count({ where: active })) >= maxActive) {
        return { status: 'limit_reached' };
      }
      const same = await tx.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM api_tokens
        WHERE revoked_at IS NULL AND expires_at > ${now} AND lower(name) = lower(${token.name})
        LIMIT 1`;
      if (same.length > 0) return { status: 'name_taken' };
      const row = await tx.apiToken.create({ data: token });
      return { status: 'created', token: toStored(row) };
    });
  }

  async list(): Promise<StoredApiToken[]> {
    const rows = await this.db.apiToken.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toStored);
  }

  async revoke(id: string, now: Date): Promise<StoredApiToken | undefined> {
    await this.db.apiToken.updateMany({
      where: { id, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    const row = await this.db.apiToken.findUnique({ where: { id } });
    return row === null ? undefined : toStored(row);
  }

  async revokeAllActive(now: Date): Promise<number> {
    const { count } = await this.db.apiToken.updateMany({
      where: { revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    return count;
  }
}
