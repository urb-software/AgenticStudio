import type { McpServer } from '../entities/mcp-server.js';
import type { McpServerLimit } from '../value-objects/mcp-server-limit.js';

export const MCP_SERVER_REPOSITORY = Symbol('MCP_SERVER_REPOSITORY');

/** The MCP server aggregate's store: the `mcp_servers` table only. */
export interface McpServerRepository {
  /**
   * Persists a new server; throws `McpServerLimitReachedError` or `McpServerNameTakenError`.
   * Atomic: a lock covers the count and the insert, and the unique name index decides a race.
   */
  add(server: McpServer, limit: McpServerLimit): Promise<void>;

  /** The server with this id, or `null`. */
  find(id: string): Promise<McpServer | null>;

  /** Every server, by name. */
  findAll(): Promise<McpServer[]>;

  /**
   * Applies the pure `change` to the server and stores it; `null` when it does not exist.
   * Throws `McpServerNameTakenError`. Atomic: the row is locked, so an edit and a check that
   * ends meanwhile never overwrite each other.
   */
  update(id: string, change: (server: McpServer) => McpServer): Promise<McpServer | null>;

  /** Deletes the server and returns it as it was; `null` when it did not exist. */
  remove(id: string): Promise<McpServer | null>;

  /**
   * Deletes through `release` at most `limit` of the `candidates` no server refers to; returns
   * how many. Writes to the table wait while it runs, so a row committed first keeps its secret.
   */
  releaseUnreferencedTokens(
    candidates: string[],
    release: (reference: string) => Promise<void>,
    limit: number,
  ): Promise<number>;
}
