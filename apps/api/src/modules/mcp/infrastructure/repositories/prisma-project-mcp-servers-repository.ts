import { Prisma } from '@agentic-studio/database';
import { Inject, Injectable } from '@nestjs/common';
import {
  DATABASE_CLIENT,
  type DatabaseClient,
} from '../../../../platform/database/database.module.js';
import { ProjectMcpServers } from '../../domain/entities/project-mcp-servers.js';
import { McpServersUnknownError } from '../../domain/errors/mcp-server-errors.js';
import type { ProjectMcpServersRepository } from '../../domain/repositories/project-mcp-servers-repository.js';

/** Prisma's code for a foreign key that names no row. */
const FOREIGN_KEY_VIOLATION = 'P2003';

/**
 * PostgreSQL adapter of {@link ProjectMcpServersRepository}: the `project_mcp_servers` table only.
 * A read inside the transaction names the ids that are not registered; the foreign keys are the
 * backstop for one deleted meanwhile, and remove a server from every project when it is deleted.
 */
@Injectable()
export class PrismaProjectMcpServersRepository implements ProjectMcpServersRepository {
  constructor(@Inject(DATABASE_CLIENT) private readonly db: DatabaseClient) {}

  async find(projectId: string): Promise<ProjectMcpServers> {
    const rows = await this.db.projectMcpServer.findMany({
      where: { projectId },
      select: { serverId: true },
    });
    return ProjectMcpServers.restore({ projectId, serverIds: rows.map((row) => row.serverId) });
  }

  async replace(servers: ProjectMcpServers): Promise<void> {
    try {
      await this.db.$transaction(async (tx) => {
        const known = new Set(
          (
            await tx.mcpServer.findMany({
              where: { id: { in: [...servers.serverIds] } },
              select: { id: true },
            })
          ).map((row) => row.id),
        );
        const unknown = servers.serverIds.filter((id) => !known.has(id));
        if (unknown.length > 0) throw new McpServersUnknownError(unknown);
        await tx.projectMcpServer.deleteMany({ where: { projectId: servers.projectId } });
        await tx.projectMcpServer.createMany({
          data: servers.serverIds.map((serverId) => ({ projectId: servers.projectId, serverId })),
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === FOREIGN_KEY_VIOLATION
      ) {
        throw new McpServersUnknownError([]);
      }
      throw error;
    }
  }
}
