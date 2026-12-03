export const PROJECT_MCP_SERVERS = Symbol('PROJECT_MCP_SERVERS');

/**
 * A server switched on for a project, as a Run takes it: name, address and the token it has, or
 * `null`. The token goes only into the Run's own secret and the claiming worker's claim.
 */
export interface ProjectMcpServer {
  name: string;
  url: string;
  token: string | null;
}

export interface ProjectMcpServers {
  /**
   * The servers switched on for the project now, by name; empty for none or an unknown project.
   * Throws when a token a server has cannot be read.
   */
  forProject(projectId: string): Promise<ProjectMcpServer[]>;
}
