import { ConnectionCheck } from '../value-objects/connection-check.js';
import { McpServerName } from '../value-objects/mcp-server-name.js';
import { McpServerUrl } from '../value-objects/mcp-server-url.js';
import type { McpServerData } from './mcp-server-data.js';

/** A registered MCP server: its name, its address and what the last connection check found. */
export class McpServer {
  private constructor(
    readonly id: string,
    readonly name: McpServerName,
    readonly url: McpServerUrl,
    readonly lastCheck: ConnectionCheck | null,
    readonly createdAt: Date,
  ) {}

  static create(id: string, name: McpServerName, url: McpServerUrl, now: Date): McpServer {
    return new McpServer(id, name, url, null, new Date(now));
  }

  static restore(data: McpServerData): McpServer {
    return new McpServer(
      data.id,
      McpServerName.restore(data.name),
      McpServerUrl.restore(data.url),
      data.lastCheck ? ConnectionCheck.restore(data.lastCheck) : null,
      new Date(data.createdAt),
    );
  }

  /** The same server with another name and/or address; a new address clears the last check. */
  edited(changes: { name?: McpServerName; url?: McpServerUrl }): McpServer {
    const url = changes.url ?? this.url;
    return new McpServer(
      this.id,
      changes.name ?? this.name,
      url,
      url.value === this.url.value ? this.lastCheck : null,
      this.createdAt,
    );
  }

  /** The same server with this check as its last; a check of another address is dropped. */
  withCheck(check: ConnectionCheck, checkedUrl: McpServerUrl): McpServer {
    if (checkedUrl.value !== this.url.value) return this;
    return new McpServer(this.id, this.name, this.url, check, this.createdAt);
  }
}
