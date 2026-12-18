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

/** The one database form of {@link isActive}: not revoked and not expired at `now`. */
function activeAt(now: Date) {
  return { revokedAt: null, expiresAt: { gt: now } };
}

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
      const active = await tx.apiToken.findMany({ where: activeAt(now), select: { name: true } });
      if (active.length >= maxActive) return { status: 'limit_reached' };
      const wanted = token.name.toLowerCase();
      if (active.some((row) => row.name.toLowerCase() === wanted)) return { status: 'name_taken' };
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

  async findByHash(tokenHash: string): Promise<StoredApiToken | null> {
    const row = await this.db.apiToken.findUnique({ where: { tokenHash } });
    return row === null ? null : toStored(row);
  }

  async touchLastUsed(id: string, now: Date, minIntervalMs: number): Promise<void> {
    const staleBefore = new Date(now.getTime() - minIntervalMs);
    await this.db.apiToken.updateMany({
      where: { id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lte: staleBefore } }] },
      data: { lastUsedAt: now },
    });
  }

  async revoke(id: string, now: Date): Promise<StoredApiToken | undefined> {
    await this.db.apiToken.updateMany({
      where: { id, ...activeAt(now) },
      data: { revokedAt: now },
    });
    const row = await this.db.apiToken.findUnique({ where: { id } });
    return row === null ? undefined : toStored(row);
  }

  async revokeAllActive(now: Date): Promise<number> {
    const { count } = await this.db.apiToken.updateMany({
      where: activeAt(now),
      data: { revokedAt: now },
    });
    return count;
  }
}
