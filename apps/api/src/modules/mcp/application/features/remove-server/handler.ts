import { Inject, Injectable } from '@nestjs/common';
import { McpServerNotFoundError } from '../../../domain/errors/mcp-server-errors.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { isMcpServerId } from '../../../domain/value-objects/mcp-server-id.js';
import { ServerTokens } from '../../server-tokens.js';

export interface RemoveServerInput {
  id: string;
}

/** Deletes the server and its token's secret. Throws `McpServerNotFoundError`. */
@Injectable()
export class RemoveServerHandler {
  constructor(
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
    private readonly tokens: ServerTokens,
  ) {}

  async execute(input: RemoveServerInput): Promise<void> {
    if (!isMcpServerId(input.id)) throw new McpServerNotFoundError();
    const removed = await this.servers.remove(input.id);
    if (!removed) throw new McpServerNotFoundError();
    await this.tokens.discard(removed.tokenRef);
  }
}
