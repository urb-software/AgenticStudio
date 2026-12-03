import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { McpServer } from '../../../domain/entities/mcp-server.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { McpServerLimit } from '../../../domain/value-objects/mcp-server-limit.js';
import { McpServerName } from '../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../domain/value-objects/mcp-server-url.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import { serverView, type ServerView } from '../../server-view.js';

export interface AddServerInput {
  name: string;
  url: string;
}

export type AddServerResult = ServerView;

/**
 * Throws `InvalidMcpServerNameError` or `InvalidMcpServerUrlError` for a name or address of
 * another form, `McpServerNameTakenError` for a taken name and `McpServerLimitReachedError` at
 * the limit.
 */
@Injectable()
export class AddServerHandler {
  constructor(
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(input: AddServerInput): Promise<AddServerResult> {
    const server = McpServer.create(
      randomUUID(),
      McpServerName.of(input.name),
      McpServerUrl.of(input.url),
      this.clock.now(),
    );
    await this.servers.add(server, McpServerLimit.standard());
    return serverView(server);
  }
}
