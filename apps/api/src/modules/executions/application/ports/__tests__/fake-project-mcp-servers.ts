import type { ProjectMcpServer, ProjectMcpServers } from '../../../../mcp/contracts/index.js';

/** What a test gives a Project: a server's token is left out for a server without one. */
export type ScriptedMcpServer = Omit<ProjectMcpServer, 'token'> & { token?: string | null };

/** A scripted {@link ProjectMcpServers}: a Project has the servers a test gave it, else none. */
export class FakeProjectMcpServers implements ProjectMcpServers {
  readonly byProject = new Map<string, ScriptedMcpServer[]>();

  failWith: Error | undefined;

  forProject(projectId: string): Promise<ProjectMcpServer[]> {
    if (this.failWith) return Promise.reject(this.failWith);
    return Promise.resolve(
      (this.byProject.get(projectId) ?? []).map((server) => ({
        ...server,
        token: server.token ?? null,
      })),
    );
  }
}
