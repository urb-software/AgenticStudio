import { Injectable } from '@nestjs/common';
import { TakeRunServersHandler } from '../../application/features/take-run-servers/handler.js';
import { ProjectNotFoundError } from '../../domain/errors/mcp-server-errors.js';
import type { ProjectMcpServer, ProjectMcpServers } from '../../contracts/index.js';

/** The servers of a project for `executions`: name, address and token, never an id or a check. */
@Injectable()
export class HandlerProjectMcpServers implements ProjectMcpServers {
  constructor(private readonly handler: TakeRunServersHandler) {}

  async forProject(projectId: string): Promise<ProjectMcpServer[]> {
    try {
      return await this.handler.execute({ projectId });
    } catch (error) {
      if (error instanceof ProjectNotFoundError) return [];
      throw error;
    }
  }
}
