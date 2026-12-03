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
    /** The secret store's reference to the token; never the token itself. */
    readonly tokenRef: string | null,
  ) {}

  static create(
    id: string,
    name: McpServerName,
    url: McpServerUrl,
    now: Date,
    tokenRef: string | null = null,
  ): McpServer {
    return new McpServer(id, name, url, null, new Date(now), tokenRef);
  }

  static restore(data: McpServerData): McpServer {
    return new McpServer(
      data.id,
      McpServerName.restore(data.name),
      McpServerUrl.restore(data.url),
      data.lastCheck ? ConnectionCheck.restore(data.lastCheck) : null,
      new Date(data.createdAt),
      data.tokenRef,
    );
  }

  get hasToken(): boolean {
    return this.tokenRef !== null;
  }

  /**
   * The same server with another name, address and/or token (`null` removes it); a new address or
   * another token clears the last check.
   */
  edited(changes: {
    name?: McpServerName;
    url?: McpServerUrl;
    tokenRef?: string | null;
  }): McpServer {
    const url = changes.url ?? this.url;
    const tokenRef = changes.tokenRef === undefined ? this.tokenRef : changes.tokenRef;
    const same = url.value === this.url.value && tokenRef === this.tokenRef;
    return new McpServer(
      this.id,
      changes.name ?? this.name,
      url,
      same ? this.lastCheck : null,
      this.createdAt,
      tokenRef,
    );
  }

  /** The same server with this check as its last; a check of another address or token is dropped. */
  withCheck(
    check: ConnectionCheck,
    checkedUrl: McpServerUrl,
    checkedTokenRef: string | null = null,
  ): McpServer {
    if (checkedUrl.value !== this.url.value || checkedTokenRef !== this.tokenRef) return this;
    return new McpServer(this.id, this.name, this.url, check, this.createdAt, this.tokenRef);
  }
}
