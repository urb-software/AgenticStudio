import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RUN_ENVIRONMENT_FILE_SECRET_OWNER,
  RUN_MCP_TOKENS_SECRET_OWNER,
} from '../../../application/ports/environment-file-snapshots.js';
import { InMemoryRunRepository } from '../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { InMemorySecretStore } from '../../../application/ports/__tests__/in-memory-secret-store.js';
import { SecretStoreEnvironmentFileSnapshots } from '../environment-file-snapshots.js';

// Test values only.

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const OWNER = { owner: RUN_ENVIRONMENT_FILE_SECRET_OWNER };

describe('Environment file snapshots', () => {
  let runs: InMemoryRunRepository;
  let secrets: InMemorySecretStore;
  let release: SecretStoreEnvironmentFileSnapshots;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    runs = new InMemoryRunRepository();
    secrets = new InMemorySecretStore();
    release = new SecretStoreEnvironmentFileSnapshots(runs, secrets);
  });

  afterEach(() => vi.restoreAllMocks());

  it("deletes one Run's snapshot and its reference, never throwing when the store is down", async () => {
    await runs.start({
      projectId: PROJECT,
      provider: 'codex',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      integrationBranch: 'dev',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
    });
    const run = (await runs.claimNext(WORKER, T0))!;
    const snapshot = await secrets.put('A=test-only-value', OWNER);
    await runs.attachEnvironmentFile(run.id, WORKER, { path: '.env', secretRef: snapshot });

    secrets.failWith = new Error('down');
    await expect(release.releaseFor(run.id)).resolves.toBeUndefined();
    expect(secrets.values.has(snapshot)).toBe(true);

    secrets.failWith = undefined;
    await release.releaseFor(run.id);

    expect(secrets.values.has(snapshot)).toBe(false);
    expect(await runs.findEnvironmentFileSecret(run.id)).toBeNull();
  });

  describe('with the tokens of the servers', () => {
    async function holding() {
      await runs.start({
        projectId: PROJECT,
        provider: 'codex',
        task: 'x',
        startCommit: 'a',
        remoteUrl: 'https://git.example.test/a.git',
        integrationBranch: 'dev',
        limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
      });
      const run = (await runs.claimNext(WORKER, T0))!;
      const file = await secrets.put('A=test-only-value', OWNER);
      const tokens = await secrets.put('{"docs":"fake-token-1"}', {
        owner: RUN_MCP_TOKENS_SECRET_OWNER,
      });
      await runs.attachEnvironmentFile(run.id, WORKER, { path: '.env', secretRef: file });
      await runs.change(run.id, (held) =>
        held.recordMcpServers(
          WORKER,
          [{ name: 'docs', url: 'https://docs.example.com/mcp', token: 'fake-token-1' }],
          tokens,
        ),
      );
      return { runId: run.id, file, tokens };
    }

    it('releases both snapshots by default, and the tokens never outlive the file by accident', async () => {
      const { runId, file, tokens } = await holding();

      await release.releaseFor(runId);

      expect(secrets.values.has(file)).toBe(false);
      expect(secrets.values.has(tokens)).toBe(false);
      expect(await runs.findMcpTokensSecret(runId)).toBeNull();
    });

    it('releases only the file when it is replaced, so the tokens stay for the resume', async () => {
      const { runId, file, tokens } = await holding();

      await release.releaseFor(runId, 'environment_file');

      expect(secrets.values.has(file)).toBe(false);
      expect(secrets.values.has(tokens)).toBe(true);
      expect(await runs.findMcpTokensSecret(runId)).toBe(tokens);
    });

    it('releases only the tokens when the servers are taken again, so the file stays', async () => {
      const { runId, file, tokens } = await holding();

      await release.releaseFor(runId, 'mcp_tokens');

      expect(secrets.values.has(tokens)).toBe(false);
      expect(secrets.values.has(file)).toBe(true);
      expect(await runs.findEnvironmentFileSecret(runId)).toBe(file);
    });

    it('never throws when the store is down, and logs no token', async () => {
      const { runId, tokens } = await holding();
      secrets.failWith = new Error('down fake-token-1');

      await expect(release.releaseFor(runId)).resolves.toBeUndefined();

      expect(secrets.values.has(tokens)).toBe(true);
      for (const call of vi.mocked(Logger.prototype.warn).mock.calls) {
        expect(String(call[0])).not.toContain('fake-token-1');
      }
    });
  });
});
