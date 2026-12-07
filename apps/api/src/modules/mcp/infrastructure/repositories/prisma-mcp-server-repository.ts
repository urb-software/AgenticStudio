import { isUniqueConstraintViolation, Prisma } from '@agentic-studio/database';
import { Inject, Injectable } from '@nestjs/common';
import {
  DATABASE_CLIENT,
  type DatabaseClient,
} from '../../../../platform/database/database.module.js';
import { McpServer } from '../../domain/entities/mcp-server.js';
import type { McpServerData } from '../../domain/entities/mcp-server-data.js';
import {
  McpServerLimitReachedError,
  McpServerNameTakenError,
} from '../../domain/errors/mcp-server-errors.js';
import type { McpServerRepository } from '../../domain/repositories/mcp-server-repository.js';
import type { McpServerLimit } from '../../domain/value-objects/mcp-server-limit.js';
import { isMcpServerId } from '../../domain/value-objects/mcp-server-id.js';

/** One transaction-scoped advisory lock serialises the adds, so the count and the insert agree. */
const ADD_LOCK = 'studio.mcp.add';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Prisma's code for a delete or update of a row that does not exist. */
const NOT_FOUND = 'P2025';

type Row = Prisma.McpServerGetPayload<Record<string, never>>;

function toolsOf(value: Prisma.JsonValue | null): { name: string; description: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    typeof item === 'object' &&
    item !== null &&
    !Array.isArray(item) &&
    typeof item.name === 'string' &&
    typeof item.description === 'string'
      ? [{ name: item.name, description: item.description }]
      : [],
  );
}

function toServer(row: Row): McpServer {
  const data: McpServerData = {
    id: row.id,
    name: row.name,
    url: row.url,
    lastCheck:
      row.lastCheckAt !== null && row.lastCheckOk !== null
        ? {
            at: row.lastCheckAt,
            ok: row.lastCheckOk,
            reason: row.lastCheckReason,
            tools: toolsOf(row.lastCheckTools),
          }
        : null,
    tokenRef: row.tokenSecretId,
    createdAt: row.createdAt,
  };
  return McpServer.restore(data);
}

/** The columns of a server; a missing check is database null, which Prisma spells `DbNull`. */
function columnsOf(server: McpServer) {
  const check = server.lastCheck?.toData() ?? null;
  return {
    name: server.name.value,
    url: server.url.value,
    tokenSecretId: server.tokenRef,
    lastCheckAt: check?.at ?? null,
    lastCheckOk: check?.ok ?? null,
    lastCheckReason: check?.reason ?? null,
    lastCheckTools: check
      ? check.tools.map((tool) => ({ name: tool.name, description: tool.description }))
      : Prisma.DbNull,
  };
}

/**
 * PostgreSQL adapter of {@link McpServerRepository}: the `mcp_servers` table only. The unique
 * index on the name, not a prior read, decides duplicate names.
 */
@Injectable()
export class PrismaMcpServerRepository implements McpServerRepository {
  constructor(@Inject(DATABASE_CLIENT) private readonly db: DatabaseClient) {}

  async add(server: McpServer, limit: McpServerLimit): Promise<void> {
    try {
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${ADD_LOCK}))`;
        if (!limit.allowsAnother(await tx.mcpServer.count())) {
          throw new McpServerLimitReachedError(limit.max);
        }
        await tx.mcpServer.create({
          data: { id: server.id, createdAt: server.createdAt, ...columnsOf(server) },
        });
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) throw new McpServerNameTakenError();
      throw error;
    }
  }

  async find(id: string): Promise<McpServer | null> {
    if (!isMcpServerId(id)) return null;
    const row = await this.db.mcpServer.findUnique({ where: { id } });
    return row ? toServer(row) : null;
  }

  async findAll(): Promise<McpServer[]> {
    const rows = await this.db.mcpServer.findMany({ orderBy: [{ name: 'asc' }] });
    return rows.map(toServer);
  }

  async update(id: string, change: (server: McpServer) => McpServer): Promise<McpServer | null> {
    if (!isMcpServerId(id)) return null;
    try {
      return await this.db.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM mcp_servers WHERE id = ${id}::uuid FOR UPDATE`;
        if (locked.length === 0) return null;
        const row = await tx.mcpServer.findUniqueOrThrow({ where: { id } });
        const changed = change(toServer(row));
        const saved = await tx.mcpServer.update({
          where: { id },
          data: columnsOf(changed),
        });
        return toServer(saved);
      });
    } catch (error) {
      if (isUniqueConstraintViolation(error)) throw new McpServerNameTakenError();
      throw error;
    }
  }

  async remove(id: string): Promise<McpServer | null> {
    if (!isMcpServerId(id)) return null;
    try {
      return toServer(await this.db.mcpServer.delete({ where: { id } }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === NOT_FOUND) {
        return null;
      }
      throw error;
    }
  }

  async releaseUnreferencedTokens(
    candidates: string[],
    release: (reference: string) => Promise<void>,
    limit: number,
  ): Promise<number> {
    const valid = candidates.filter((reference) => UUID.test(reference));
    if (valid.length === 0 || limit <= 0) return 0;
    return this.db.$transaction(async (tx) => {
      // SHARE blocks inserts and updates of the table until commit, reads stay free.
      await tx.$executeRaw`LOCK TABLE mcp_servers IN SHARE MODE`;
      const rows = await tx.$queryRaw<{ ref: string }[]>`
        SELECT token_secret_id::text AS ref FROM mcp_servers
        WHERE token_secret_id = ANY(${valid}::uuid[])`;
      const referenced = new Set(rows.map((row) => row.ref));
      let deleted = 0;
      for (const reference of valid) {
        if (deleted >= limit) break;
        if (referenced.has(reference)) continue;
        await release(reference);
        deleted += 1;
      }
      return deleted;
    });
  }
}
