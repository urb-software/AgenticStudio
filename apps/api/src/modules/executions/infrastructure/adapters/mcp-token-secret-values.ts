import { Inject, Injectable } from '@nestjs/common';
import {
  SECRET_STORE,
  SecretNotFoundError,
  type SecretStore,
} from '../../../../platform/secrets/index.js';
import { RUN_REPOSITORY, type RunRepository } from '../../domain/repositories/run-repository.js';
import { RunMcpTokens } from '../../domain/value-objects/run-mcp-tokens.js';
import type { RunSecretValues } from '../../application/ports/run-secret-values.js';

/**
 * Every token of the Run's MCP servers. None when the Run has no tokens or its snapshot was
 * deleted; any other secret-store failure propagates, so nothing is stored unredacted.
 */
@Injectable()
export class McpTokenSecretValues implements RunSecretValues {
  constructor(
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
  ) {}

  async forRun(runId: string): Promise<string[]> {
    const secretRef = await this.runs.findMcpTokensSecret(runId);
    if (secretRef === null) return [];
    try {
      return RunMcpTokens.parse(await this.secrets.get(secretRef)).values();
    } catch (error) {
      if (error instanceof SecretNotFoundError) return [];
      throw error;
    }
  }
}
