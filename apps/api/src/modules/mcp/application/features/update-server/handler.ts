import { Inject, Injectable } from '@nestjs/common';
import { McpServerNotFoundError } from '../../../domain/errors/mcp-server-errors.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { isMcpServerId } from '../../../domain/value-objects/mcp-server-id.js';
import { McpServerName } from '../../../domain/value-objects/mcp-server-name.js';
import { McpServerToken } from '../../../domain/value-objects/mcp-server-token.js';
import { McpServerUrl } from '../../../domain/value-objects/mcp-server-url.js';
import { ServerTokens } from '../../server-tokens.js';
import { serverView, type ServerView } from '../../server-view.js';

export interface UpdateServerInput {
  id: string;
  /** Left as it is when unset. */
  name?: string;
  /** Left as it is when unset; a new address clears the last check. */
  url?: string;
  /** Left as it is when unset; a string replaces the token, `null` removes it. */
  token?: string | null;
}

export type UpdateServerResult = ServerView;

/**
 * Throws `McpServerNotFoundError`, `InvalidMcpServerNameError`, `InvalidMcpServerUrlError`,
 * `InvalidMcpServerTokenError` or `McpServerNameTakenError`. The earlier token secret is deleted
 * once the edit is stored; a new one stored for an edit that fails is deleted again.
 */
@Injectable()
export class UpdateServerHandler {
  constructor(
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
    private readonly tokens: ServerTokens,
  ) {}

  async execute(input: UpdateServerInput): Promise<UpdateServerResult> {
    if (!isMcpServerId(input.id)) throw new McpServerNotFoundError();
    const changes = {
      name: input.name === undefined ? undefined : McpServerName.of(input.name),
      url: input.url === undefined ? undefined : McpServerUrl.of(input.url),
    };
    const token =
      input.token === undefined || input.token === null ? null : McpServerToken.of(input.token);
    const newRef = token === null ? null : await this.tokens.keep(token);
    let earlierRef: string | null = null;
    let updated: Awaited<ReturnType<McpServerRepository['update']>>;
    try {
      updated = await this.servers.update(input.id, (server) => {
        earlierRef = server.tokenRef;
        return server.edited({
          ...(changes.name ? { name: changes.name } : {}),
          ...(changes.url ? { url: changes.url } : {}),
          ...(input.token === undefined ? {} : { tokenRef: newRef }),
        });
      });
    } catch (error) {
      await this.tokens.discard(newRef);
      throw error;
    }
    if (!updated) {
      await this.tokens.discard(newRef);
      throw new McpServerNotFoundError();
    }
    if (input.token !== undefined) await this.tokens.discard(earlierRef);
    return serverView(updated);
  }
}
