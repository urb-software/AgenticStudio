export const PROJECT_MCP_SERVERS = Symbol('PROJECT_MCP_SERVERS');

/** A server switched on for a project, as a Run is handed it: nothing but name and address. */
export interface ProjectMcpServer {
  name: string;
  url: string;
}

export interface ProjectMcpServers {
  /** The servers switched on for the project now, by name; empty for none or an unknown project. */
  forProject(projectId: string): Promise<ProjectMcpServer[]>;
}
