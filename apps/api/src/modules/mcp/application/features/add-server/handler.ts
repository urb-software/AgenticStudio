import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { McpServer } from '../../../domain/entities/mcp-server.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { McpServerLimit } from '../../../domain/value-objects/mcp-server-limit.js';
import { McpServerName } from '../../../domain/value-objects/mcp-server-name.js';
import { McpServerToken } from '../../../domain/value-objects/mcp-server-token.js';
import { McpServerUrl } from '../../../domain/value-objects/mcp-server-url.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import { ServerTokens } from '../../server-tokens.js';
import { serverView, type ServerView } from '../../server-view.js';

export interface AddServerInput {
  name: string;
  url: string;
  /** Kept in the secret store; unset for a server without one. */
  token?: string;
}

export type AddServerResult = ServerView;

/**
 * Throws `InvalidMcpServerNameError`, `InvalidMcpServerUrlError` or `InvalidMcpServerTokenError`
 * for a name, address or token of another form, `McpServerNameTakenError` for a taken name and
 * `McpServerLimitReachedError` at the limit. A token stored for a server that is then refused is
 * deleted again.
 */
@Injectable()
export class AddServerHandler {
  constructor(
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
    private readonly tokens: ServerTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(input: AddServerInput): Promise<AddServerResult> {
    const name = McpServerName.of(input.name);
    const url = McpServerUrl.of(input.url);
    const token = input.token === undefined ? null : McpServerToken.of(input.token);
    const tokenRef = token === null ? null : await this.tokens.keep(token);
    const server = McpServer.create(randomUUID(), name, url, this.clock.now(), tokenRef);
    try {
      await this.servers.add(server, McpServerLimit.standard());
    } catch (error) {
      await this.tokens.discard(tokenRef);
      throw error;
    }
    return serverView(server);
  }
}
