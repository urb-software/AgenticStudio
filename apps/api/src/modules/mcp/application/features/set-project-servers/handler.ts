import { Inject, Injectable } from '@nestjs/common';
import { PROJECT_DIRECTORY, type ProjectDirectory } from '../../../../projects/contracts/index.js';
import { ProjectMcpServers } from '../../../domain/entities/project-mcp-servers.js';
import { ProjectNotFoundError } from '../../../domain/errors/mcp-server-errors.js';
import {
  PROJECT_MCP_SERVERS_REPOSITORY,
  type ProjectMcpServersRepository,
} from '../../../domain/repositories/project-mcp-servers-repository.js';
import { McpServerLimit } from '../../../domain/value-objects/mcp-server-limit.js';

export interface SetProjectServersInput {
  projectId: string;
  serverIds: readonly string[];
}

/**
 * Makes the servers switched on for the project exactly `serverIds`; a Run that is working keeps
 * what it had. Throws `ProjectNotFoundError`, `McpServersUnknownError` and
 * `TooManyServersChosenError`.
 */
@Injectable()
export class SetProjectServersHandler {
  constructor(
    @Inject(PROJECT_DIRECTORY) private readonly projectDirectory: ProjectDirectory,
    @Inject(PROJECT_MCP_SERVERS_REPOSITORY)
    private readonly bindings: ProjectMcpServersRepository,
  ) {}

  async execute(input: SetProjectServersInput): Promise<void> {
    if ((await this.projectDirectory.kindOf(input.projectId)) === null)
      throw new ProjectNotFoundError();
    await this.bindings.replace(
      ProjectMcpServers.choose(input.projectId, input.serverIds, McpServerLimit.standard()),
    );
  }
}
