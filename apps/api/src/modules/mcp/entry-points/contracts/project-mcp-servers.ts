import { Injectable } from '@nestjs/common';
import { GetProjectServersHandler } from '../../application/features/get-project-servers/handler.js';
import { ProjectNotFoundError } from '../../domain/errors/mcp-server-errors.js';
import type { ProjectMcpServer, ProjectMcpServers } from '../../contracts/index.js';

/** The servers of a project for `executions`: name and address only, never an id or a check. */
@Injectable()
export class HandlerProjectMcpServers implements ProjectMcpServers {
  constructor(private readonly handler: GetProjectServersHandler) {}

  async forProject(projectId: string): Promise<ProjectMcpServer[]> {
    try {
      return (await this.handler.execute({ projectId })).map(({ name, url }) => ({ name, url }));
    } catch (error) {
      if (error instanceof ProjectNotFoundError) return [];
      throw error;
    }
  }
}
