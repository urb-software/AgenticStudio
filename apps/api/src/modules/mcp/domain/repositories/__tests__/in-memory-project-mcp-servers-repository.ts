import { ProjectMcpServers } from '../../entities/project-mcp-servers.js';
import { McpServersUnknownError } from '../../errors/mcp-server-errors.js';
import type { ProjectMcpServersRepository } from '../project-mcp-servers-repository.js';
import type { InMemoryMcpServerRepository } from './in-memory-mcp-server-repository.js';

export class InMemoryProjectMcpServersRepository implements ProjectMcpServersRepository {
  readonly sets = new Map<string, readonly string[]>();

  constructor(private readonly registry: InMemoryMcpServerRepository) {}

  find(projectId: string): Promise<ProjectMcpServers> {
    return Promise.resolve(
      ProjectMcpServers.restore({ projectId, serverIds: this.sets.get(projectId) ?? [] }),
    );
  }

  replace(servers: ProjectMcpServers): Promise<void> {
    const unknown = servers.serverIds.filter((id) => !this.registry.servers.has(id));
    if (unknown.length > 0) return Promise.reject(new McpServersUnknownError(unknown));
    this.sets.set(servers.projectId, servers.serverIds);
    return Promise.resolve();
  }

  /** What removing a server does in the database: it leaves every project. */
  forget(serverId: string): void {
    for (const [projectId, ids] of this.sets) {
      this.sets.set(
        projectId,
        ids.filter((id) => id !== serverId),
      );
    }
  }
}
