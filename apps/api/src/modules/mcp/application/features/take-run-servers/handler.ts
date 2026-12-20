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
import { ServerTokens } from '../../server-tokens.js';

export interface TakeRunServersInput {
  projectId: string;
}

/** A server switched on for a project, with the token it has, for a Run. */
export interface RunServer {
  name: string;
  url: string;
  token: string | null;
}

export type TakeRunServersResult = RunServer[];

/**
 * The servers switched on for the project, by name, with their tokens, for the claim of a Run
 * that takes them. A token that cannot be read propagates: a Run never starts without a token
 * its server has. Throws `ProjectNotFoundError`.
 */
@Injectable()
export class TakeRunServersHandler {
  constructor(
    @Inject(PROJECT_DIRECTORY) private readonly projectDirectory: ProjectDirectory,
    @Inject(PROJECT_MCP_SERVERS_REPOSITORY)
    private readonly bindings: ProjectMcpServersRepository,
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
    private readonly tokens: ServerTokens,
  ) {}

  async execute(input: TakeRunServersInput): Promise<TakeRunServersResult> {
    if ((await this.projectDirectory.kindOf(input.projectId)) === null)
      throw new ProjectNotFoundError();
    const on = new Set((await this.bindings.find(input.projectId)).serverIds);
    const taken: RunServer[] = [];
    for (const server of (await this.servers.findAll()).filter(({ id }) => on.has(id))) {
      taken.push({
        name: server.name.value,
        url: server.url.value,
        token: server.tokenRef === null ? null : await this.tokens.read(server.tokenRef),
      });
    }
    return taken;
  }
}
