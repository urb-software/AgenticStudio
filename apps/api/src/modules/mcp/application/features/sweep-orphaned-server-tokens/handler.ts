import { Inject, Injectable, Logger } from '@nestjs/common';
import { SECRET_STORE, type SecretStore } from '../../../../../platform/secrets/index.js';
import {
  MCP_SERVER_REPOSITORY,
  type McpServerRepository,
} from '../../../domain/repositories/mcp-server-repository.js';
import { MCP_SERVER_TOKEN_SECRET_OWNER } from '../../server-tokens.js';

/** A token this old and unreferenced is a leftover: a save that was never finished. */
export const MCP_SERVER_TOKEN_ORPHAN_AGE_MS = 60 * 60 * 1000;
/** At most this many leftovers are deleted in one pass. */
export const MCP_SERVER_TOKEN_SWEEP_BATCH = 100;

export interface SweepOrphanedServerTokensInput {
  batchSize?: number;
}

export interface SweepOrphanedServerTokensResult {
  deleted: number;
}

/**
 * Deletes server tokens that no server refers to. Candidates are the registry's tokens at least
 * an hour old by the secret store's clock; the repository re-checks the references and deletes
 * under one lock, so a server saved meanwhile keeps its token. Never throws.
 */
@Injectable()
export class SweepOrphanedServerTokensHandler {
  private readonly logger = new Logger('ServerTokenSweep');

  constructor(
    @Inject(MCP_SERVER_REPOSITORY) private readonly servers: McpServerRepository,
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
  ) {}

  async execute(
    options: SweepOrphanedServerTokensInput = {},
  ): Promise<SweepOrphanedServerTokensResult> {
    let deleted = 0;
    try {
      const candidates = await this.secrets.listOlderThan(
        MCP_SERVER_TOKEN_SECRET_OWNER,
        MCP_SERVER_TOKEN_ORPHAN_AGE_MS,
      );
      if (candidates.length > 0) {
        deleted = await this.servers.releaseUnreferencedTokens(
          candidates,
          (ref) => this.secrets.delete(ref),
          options.batchSize ?? MCP_SERVER_TOKEN_SWEEP_BATCH,
        );
      }
    } catch (error) {
      // Only the class name: nothing logged here can hold a token or a reference.
      const name =
        error instanceof Error && /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : 'Error';
      this.logger.warn(`Could not sweep the leftover server tokens (${name}); retried later.`);
    }
    this.logger.log(`Deleted ${deleted} leftover server token(s).`);
    return { deleted };
  }
}
