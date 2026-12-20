import { Inject, Injectable } from '@nestjs/common';
import { PROJECT_DIRECTORY, type ProjectDirectory } from '../../../../projects/contracts/index.js';
import { ProjectNotFoundError } from '../../../domain/errors/mcp-server-errors.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import {
  PROJECT_MCP_SERVERS_REPOSITORY,
  type ProjectMcpServersRepository,
} from '../../../domain/repositories/project-mcp-servers-repository.js';

export interface GetProjectServersInput {
  projectId: string;
}

/** A server switched on for a project. */
export interface ProjectServerView {
  id: string;
  name: string;
  url: string;
}

export type GetProjectServersResult = ProjectServerView[];

/**
 * The servers switched on for the project, by name. A server removed since the set was read is
 * left out. Throws `ProjectNotFoundError`.
 */
@Injectable()
export class GetProjectServersHandler {
  constructor(
    @Inject(PROJECT_DIRECTORY) private readonly projectDirectory: ProjectDirectory,
    @Inject(PROJECT_MCP_SERVERS_REPOSITORY)
    private readonly bindings: ProjectMcpServersRepository,
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
  ) {}

  async execute(input: GetProjectServersInput): Promise<GetProjectServersResult> {
    if ((await this.projectDirectory.kindOf(input.projectId)) === null)
      throw new ProjectNotFoundError();
    const on = new Set((await this.bindings.find(input.projectId)).serverIds);
    return (await this.servers.findAll())
      .filter((server) => on.has(server.id))
      .map((server) => ({ id: server.id, name: server.name.value, url: server.url.value }));
  }
}
