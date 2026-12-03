import { Inject, Injectable } from '@nestjs/common';
import { McpServerNotFoundError } from '../../../domain/errors/mcp-server-errors.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { isMcpServerId } from '../../../domain/value-objects/mcp-server-id.js';
import { McpServerName } from '../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../domain/value-objects/mcp-server-url.js';
import { serverView, type ServerView } from '../../server-view.js';

export interface UpdateServerInput {
  id: string;
  /** Left as it is when unset. */
  name?: string;
  /** Left as it is when unset; a new address clears the last check. */
  url?: string;
}

export type UpdateServerResult = ServerView;

/**
 * Throws `McpServerNotFoundError`, `InvalidMcpServerNameError`, `InvalidMcpServerUrlError` or
 * `McpServerNameTakenError`.
 */
@Injectable()
export class UpdateServerHandler {
  constructor(@Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository) {}

  async execute(input: UpdateServerInput): Promise<UpdateServerResult> {
    if (!isMcpServerId(input.id)) throw new McpServerNotFoundError();
    const changes = {
      name: input.name === undefined ? undefined : McpServerName.of(input.name),
      url: input.url === undefined ? undefined : McpServerUrl.of(input.url),
    };
    const updated = await this.servers.update(input.id, (server) =>
      server.edited({
        ...(changes.name ? { name: changes.name } : {}),
        ...(changes.url ? { url: changes.url } : {}),
      }),
    );
    if (!updated) throw new McpServerNotFoundError();
    return serverView(updated);
  }
}
