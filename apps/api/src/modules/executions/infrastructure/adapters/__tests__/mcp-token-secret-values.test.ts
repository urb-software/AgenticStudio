import { beforeEach, describe, expect, it } from 'vitest';
import { RUN_MCP_TOKENS_SECRET_OWNER } from '../../../application/ports/environment-file-snapshots.js';
import { InMemorySecretStore } from '../../../application/ports/__tests__/in-memory-secret-store.js';
import { InMemoryRunRepository } from '../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { CombinedRunSecretValues } from '../combined-run-secret-values.js';
import { EnvironmentFileSecretValues } from '../environment-file-secret-values.js';
import { McpTokenSecretValues } from '../mcp-token-secret-values.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');

describe('the tokens of the servers as known values', () => {
  let runs: InMemoryRunRepository;
  let secrets: InMemorySecretStore;
  let runId: string;

  beforeEach(async () => {
    runs = new InMemoryRunRepository();
    secrets = new InMemorySecretStore();
    await runs.start({
      projectId: PROJECT,
      provider: 'codex',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      integrationBranch: 'dev',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
    });
    runId = (await runs.claimNext(WORKER, T0))!.id;
  });

  const hold = async (map: Record<string, string>) => {
    const ref = await secrets.put(JSON.stringify(map), { owner: RUN_MCP_TOKENS_SECRET_OWNER });
    await runs.change(runId, (run) =>
      run.recordMcpServers(
        WORKER,
        Object.entries(map).map(([name, token]) => ({
          name,
          url: `https://${name}.example.com/mcp`,
          token,
        })),
        ref,
      ),
    );
    return ref;
  };

  it('gives every token of the Run', async () => {
    await hold({ docs: 'fake-token-1', wiki: 'fake-token-2' });

    expect(await new McpTokenSecretValues(runs, secrets).forRun(runId)).toEqual([
      'fake-token-1',
      'fake-token-2',
    ]);
  });

  it('gives none for a Run without tokens, or once the snapshot was deleted', async () => {
    const values = new McpTokenSecretValues(runs, secrets);
    expect(await values.forRun(runId)).toEqual([]);
    const ref = await hold({ docs: 'fake-token-1' });
    await secrets.delete(ref);

    expect(await values.forRun(runId)).toEqual([]);
  });

  it('fails closed when the secret store fails, so nothing is stored unredacted', async () => {
    await hold({ docs: 'fake-token-1' });
    secrets.failWith = new Error('The secret store is unavailable.');

    await expect(new McpTokenSecretValues(runs, secrets).forRun(runId)).rejects.toThrow(
      'unavailable',
    );
  });

  it('is one list with the values of the Environment file, tokens included', async () => {
    const file = await secrets.put('DB_PASSWORD=test-only-pw\n', {
      owner: 'executions.run-environment-file',
    });
    await runs.attachEnvironmentFile(runId, WORKER, { path: '.env', secretRef: file });
    await hold({ docs: 'fake-token-1' });
    const combined = new CombinedRunSecretValues([
      new EnvironmentFileSecretValues(runs, secrets),
      new McpTokenSecretValues(runs, secrets),
    ]);

    expect((await combined.forRun(runId)).sort()).toEqual(['fake-token-1', 'test-only-pw']);
  });
});
