import { Inject, Injectable } from '@nestjs/common';
import { McpServerNotFoundError } from '../../../domain/errors/mcp-server-errors.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { ConnectionCheck } from '../../../domain/value-objects/connection-check.js';
import { isMcpServerId } from '../../../domain/value-objects/mcp-server-id.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import {
  MCP_CONNECTION_CHECKER,
  type McpConnectionChecker,
} from '../../ports/connection-checker.js';
import { connectionCheckView, type ConnectionCheckView } from '../../server-view.js';

export interface CheckServerInput {
  id: string;
}

export type CheckServerResult = ConnectionCheckView;

/**
 * Contacts the server at its stored address and keeps what it found as the server's last check.
 * The result is shown even when the server was removed or got another address while the check
 * ran; then nothing is kept. Throws `McpServerNotFoundError`.
 */
@Injectable()
export class CheckServerHandler {
  constructor(
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
    @Inject(MCP_CONNECTION_CHECKER) private readonly checker: McpConnectionChecker,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(input: CheckServerInput): Promise<CheckServerResult> {
    if (!isMcpServerId(input.id)) throw new McpServerNotFoundError();
    const server = await this.servers.find(input.id);
    if (!server) throw new McpServerNotFoundError();
    const outcome = await this.checker.check(server.url.value);
    const at = this.clock.now();
    const check = outcome.ok
      ? ConnectionCheck.answered(at, outcome.tools)
      : ConnectionCheck.failed(at, outcome.reason);
    await this.servers.update(server.id, (current) => current.withCheck(check, server.url));
    return connectionCheckView(check);
  }
}
