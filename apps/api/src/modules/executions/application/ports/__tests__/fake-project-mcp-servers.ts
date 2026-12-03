import type { ProjectMcpServer, ProjectMcpServers } from '../../../../mcp/contracts/index.js';

/** A scripted {@link ProjectMcpServers}: a Project has the servers a test gave it, else none. */
export class FakeProjectMcpServers implements ProjectMcpServers {
  readonly byProject = new Map<string, ProjectMcpServer[]>();

  failWith: Error | undefined;

  forProject(projectId: string): Promise<ProjectMcpServer[]> {
    if (this.failWith) return Promise.reject(this.failWith);
    return Promise.resolve((this.byProject.get(projectId) ?? []).map((server) => ({ ...server })));
  }
}
