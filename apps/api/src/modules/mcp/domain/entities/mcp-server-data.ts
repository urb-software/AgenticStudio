import type { ConnectionCheckData } from '../value-objects/connection-check.js';

/** What a server is restored from: the plain data its repository holds. */
export interface McpServerData {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly lastCheck: ConnectionCheckData | null;
  /** The secret store's reference to the server's token; `null` for a server without one. */
  readonly tokenRef: string | null;
  readonly createdAt: Date;
}
