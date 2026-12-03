import type { ProjectMcpServers } from '../entities/project-mcp-servers.js';

export const PROJECT_MCP_SERVERS_REPOSITORY = Symbol('PROJECT_MCP_SERVERS_REPOSITORY');

/** The store of the servers switched on per project: the `project_mcp_servers` table only. */
export interface ProjectMcpServersRepository {
  /** The servers switched on for the project; empty for none or an unknown project. */
  find(projectId: string): Promise<ProjectMcpServers>;

  /**
   * Makes the project's set exactly `servers`. Throws `McpServersUnknownError` when a server is
   * not registered (also one removed meanwhile) and stores nothing then. Atomic.
   */
  replace(servers: ProjectMcpServers): Promise<void>;
}
