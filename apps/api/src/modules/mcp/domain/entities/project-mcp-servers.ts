import { McpServersUnknownError, TooManyServersChosenError } from '../errors/mcp-server-errors.js';
import type { McpServerLimit } from '../value-objects/mcp-server-limit.js';
import { isMcpServerId } from '../value-objects/mcp-server-id.js';
import type { ProjectMcpServersData } from './project-mcp-servers-data.js';

/** The set of registered servers switched on for one project; it never holds an id twice. */
export class ProjectMcpServers {
  private constructor(
    readonly projectId: string,
    readonly serverIds: readonly string[],
  ) {}

  static restore(data: ProjectMcpServersData): ProjectMcpServers {
    return new ProjectMcpServers(data.projectId, [...data.serverIds]);
  }

  /**
   * The set a replacement asks for: ids of another form are unknown servers
   * ({@link McpServersUnknownError}), and no more than the registry's limit may be chosen.
   */
  static choose(
    projectId: string,
    serverIds: readonly string[],
    limit: McpServerLimit,
  ): ProjectMcpServers {
    const unique = [...new Set(serverIds.map((id) => id.toLowerCase()))];
    const malformed = unique.filter((id) => !isMcpServerId(id));
    if (malformed.length > 0) throw new McpServersUnknownError(malformed);
    if (unique.length > limit.max) throw new TooManyServersChosenError(limit.max);
    return new ProjectMcpServers(projectId, unique);
  }
}
