import { Inject, Injectable, Logger } from '@nestjs/common';
import { SECRET_STORE, type SecretStore } from '../../../platform/secrets/index.js';
import type { McpServerToken } from '../domain/value-objects/mcp-server-token.js';

/** The owner label of the registry's tokens in the secret store. */
export const MCP_SERVER_TOKEN_SECRET_OWNER = 'mcp.server-token';

/** Where the registry's tokens live: the secret store, never a table or a view. */
@Injectable()
export class ServerTokens {
  private readonly logger = new Logger('ServerTokens');

  constructor(@Inject(SECRET_STORE) private readonly secrets: SecretStore) {}

  /**
   * Stores the token and returns the reference the server row keeps. The caller saves it at once:
   * the leftover-token sweep assumes a secret is never referenced after its first hour.
   */
  keep(token: McpServerToken): Promise<string> {
    return this.secrets.put(token.value, { owner: MCP_SERVER_TOKEN_SECRET_OWNER });
  }

  /** The token behind a reference; the secret store's errors propagate. */
  read(ref: string): Promise<string> {
    return this.secrets.get(ref);
  }

  /** Deletes a token that is no longer referenced. Never throws: a failure is logged by class name. */
  async discard(ref: string | null): Promise<void> {
    if (ref === null) return;
    try {
      await this.secrets.delete(ref);
    } catch (error) {
      // Only the class name: nothing logged here can hold the token.
      const name =
        error instanceof Error && /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : 'Error';
      this.logger.warn(`Could not delete a token of the registry (${name}).`);
    }
  }
}
