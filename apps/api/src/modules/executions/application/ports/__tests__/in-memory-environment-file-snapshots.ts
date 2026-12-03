import type { SecretStore } from '../../../../../platform/secrets/index.js';
import type { RunRepository } from '../../../domain/repositories/run-repository.js';
import type { EnvironmentFileSnapshots, SnapshotScope } from '../environment-file-snapshots.js';

/**
 * A fake {@link EnvironmentFileSnapshots} for the handler tests: it releases the Run's snapshots
 * from the in-memory store, as the real adapter does from the secret store (that one has its own
 * tests).
 */
export class InMemoryEnvironmentFileSnapshots implements EnvironmentFileSnapshots {
  constructor(
    private readonly runs: RunRepository,
    private readonly secrets: SecretStore,
  ) {}

  async releaseFor(runId: string, scope: SnapshotScope = 'all'): Promise<void> {
    if (scope !== 'mcp_tokens') {
      const ref = await this.runs.findEnvironmentFileSecret(runId);
      if (ref !== null) {
        await this.secrets.delete(ref);
        await this.runs.clearEnvironmentFileSecret(runId, ref);
      }
    }
    if (scope !== 'environment_file') {
      const ref = await this.runs.findMcpTokensSecret(runId);
      if (ref !== null) {
        await this.secrets.delete(ref);
        await this.runs.clearMcpTokensSecret(runId, ref);
      }
    }
  }
}
