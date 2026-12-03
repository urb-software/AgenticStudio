import { Inject, Injectable } from '@nestjs/common';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { serverView, type ServerView } from '../../server-view.js';

export type ListServersResult = ServerView[];

/** Every registered server, by name, with the result of its last connection check. */
@Injectable()
export class ListServersHandler {
  constructor(@Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository) {}

  async execute(): Promise<ListServersResult> {
    return (await this.servers.findAll()).map(serverView);
  }
}
