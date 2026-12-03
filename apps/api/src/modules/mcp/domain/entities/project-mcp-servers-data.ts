/** What the servers of a project are restored from: the plain data its repository holds. */
export interface ProjectMcpServersData {
  readonly projectId: string;
  readonly serverIds: readonly string[];
}
