import { Inject, Injectable, Logger } from '@nestjs/common';
import { SECRET_STORE, type SecretStore } from '../../../../platform/secrets/index.js';
import { RUN_REPOSITORY, type RunRepository } from '../../domain/repositories/run-repository.js';
import {
  type EnvironmentFileSnapshots,
  type SnapshotScope,
} from '../../application/ports/environment-file-snapshots.js';

/** Never throws: a failure is logged by class name and retried at the next call. */
@Injectable()
export class SecretStoreEnvironmentFileSnapshots implements EnvironmentFileSnapshots {
  private readonly logger = new Logger('EnvironmentFileSnapshots');

  constructor(
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
  ) {}

  async releaseFor(runId: string, scope: SnapshotScope = 'all'): Promise<void> {
    if (scope !== 'mcp_tokens') {
      await this.guarded(`the Environment file snapshot of run ${runId}`, async () => {
        const secretRef = await this.runs.findEnvironmentFileSecret(runId);
        if (secretRef === null) return;
        await this.secrets.delete(secretRef);
        await this.runs.clearEnvironmentFileSecret(runId, secretRef);
      });
    }
    if (scope !== 'environment_file') {
      await this.guarded(`the MCP token snapshot of run ${runId}`, async () => {
        const secretRef = await this.runs.findMcpTokensSecret(runId);
        if (secretRef === null) return;
        await this.secrets.delete(secretRef);
        await this.runs.clearMcpTokensSecret(runId, secretRef);
      });
    }
  }

  private async guarded(what: string, release: () => Promise<void>): Promise<void> {
    try {
      await release();
    } catch (error) {
      this.logger.warn(`Could not release ${what}; retried later (${errorName(error)}).`);
    }
  }
}

/** Only the error's class name: nothing logged here can hold a secret value. */
function errorName(error: unknown): string {
  return error instanceof Error && /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : 'Error';
}
