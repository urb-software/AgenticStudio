import { Inject, Injectable } from '@nestjs/common';
import { McpServerNotFoundError } from '../../../domain/errors/mcp-server-errors.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { isMcpServerId } from '../../../domain/value-objects/mcp-server-id.js';

export interface RemoveServerInput {
  id: string;
}

/** Deletes the server. Throws `McpServerNotFoundError`. */
@Injectable()
export class RemoveServerHandler {
  constructor(@Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository) {}

  async execute(input: RemoveServerInput): Promise<void> {
    if (!isMcpServerId(input.id)) throw new McpServerNotFoundError();
    if (!(await this.servers.remove(input.id))) throw new McpServerNotFoundError();
  }
}
