import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RUN_ENVIRONMENT_FILE_ORPHAN_AGE_MS } from '../../../../domain/value-objects/run-environment-file.js';
import {
  RUN_ENVIRONMENT_FILE_SECRET_OWNER,
  RUN_MCP_TOKENS_SECRET_OWNER,
} from '../../../ports/environment-file-snapshots.js';
import { LostWorkerRule } from '../../../../domain/value-objects/lost-worker-rule.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { ReleaseFinalSnapshotsHandler } from '../handler.js';

// Test values only.

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const OTHER = '4a3c9d2f-5e6b-4c7d-8e9f-0a1b2c3d4e5f';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const OWNER = { owner: RUN_ENVIRONMENT_FILE_SECRET_OWNER };

describe('ReleaseFinalSnapshotsHandler', () => {
  let runs: InMemoryRunRepository;
  let secrets: InMemorySecretStore;
  let release: ReleaseFinalSnapshotsHandler;
  let now: Date;

  async function claimedWithSnapshot(projectId: string, content: string) {
    await runs.start({
      projectId,
      provider: 'codex',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      integrationBranch: 'dev',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
    });
    const run = (await runs.claimNext(WORKER, T0))!;
    const snapshot = await secrets.put(content, OWNER);
    await runs.attachEnvironmentFile(run.id, WORKER, { path: '.env', secretRef: snapshot });
    return { runId: run.id, snapshot };
  }

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    runs = new InMemoryRunRepository();
    secrets = new InMemorySecretStore();
    now = T0;
    release = new ReleaseFinalSnapshotsHandler(
      runs,
      secrets,
      { now: () => now },
      { retentionDays: 7 },
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it("deletes the snapshots of Runs that ended any way, e.g. a lost worker, and keeps the others'", async () => {
    const lost = await claimedWithSnapshot(PROJECT, 'A=test-only-lost');
    const { staleBefore, failure } = LostWorkerRule.at(new Date(T0.getTime() + 61_000), 60);
    await runs.failStaleClaims(staleBefore, failure, failure, T0);
    const live = await claimedWithSnapshot(OTHER, 'B=test-only-live');

    await release.execute();

    expect(secrets.values.has(lost.snapshot)).toBe(false);
    expect(await runs.findEnvironmentFileSecret(lost.runId)).toBeNull();
    expect(secrets.values.has(live.snapshot)).toBe(true);
  });

  it('deletes snapshots no Run references once they are an hour old', async () => {
    const kept = await claimedWithSnapshot(PROJECT, 'A=test-only-kept');
    const orphan = await secrets.put('B=test-only-orphan', OWNER);
    const otherOwner = await secrets.put('key', { owner: 'projects.deploy-key' });
    secrets.now += RUN_ENVIRONMENT_FILE_ORPHAN_AGE_MS;
    const young = await secrets.put('C=test-only-young', OWNER);

    await release.execute();

    expect([...secrets.values.keys()].sort()).toEqual([kept.snapshot, otherOwner, young].sort());
    expect(secrets.values.has(orphan)).toBe(false);
  });

  it('keeps the snapshot of a failed delivery that can be retried, for the retention period', async () => {
    const run = await claimedWithSnapshot(PROJECT, 'A=test-only-retry');
    for (const [from, to] of [
      ['preparing', 'running'],
      ['running', 'failed'],
    ] as const) {
      await runs.transitionClaimed({
        runId: run.runId,
        workerId: WORKER,
        from,
        to,
        failure: to === 'failed' ? { code: 'delivery_failed', detail: 'refused' } : null,
        cancelRequested: false,
        now: T0,
      });
    }

    now = new Date(T0.getTime() + 6 * DAY);
    await release.execute();
    expect(secrets.values.has(run.snapshot)).toBe(true);

    await runs.requestDeliveryRetry(run.runId);
    now = new Date(T0.getTime() + 8 * DAY);
    await release.execute();
    expect(secrets.values.has(run.snapshot)).toBe(true);
  });

  it('deletes the snapshot of a retryable failed delivery once the retention period is over', async () => {
    const run = await claimedWithSnapshot(PROJECT, 'A=test-only-retry');
    for (const [from, to] of [
      ['preparing', 'running'],
      ['running', 'failed'],
    ] as const) {
      await runs.transitionClaimed({
        runId: run.runId,
        workerId: WORKER,
        from,
        to,
        failure: to === 'failed' ? { code: 'delivery_failed', detail: 'refused' } : null,
        cancelRequested: false,
        now: T0,
      });
    }

    now = new Date(T0.getTime() + 7 * DAY + 1);
    await release.execute();

    expect(secrets.values.has(run.snapshot)).toBe(false);
  });

  it('never throws when the store is unavailable', async () => {
    await claimedWithSnapshot(PROJECT, 'A=test-only-value');
    secrets.failWith = new Error('down');

    await expect(release.execute()).resolves.toBeUndefined();
  });

  describe('the tokens of the servers', () => {
    const TOKENS = { owner: RUN_MCP_TOKENS_SECRET_OWNER };

    async function claimedWithTokens(projectId: string) {
      await runs.start({
        projectId,
        provider: 'codex',
        task: 'x',
        startCommit: 'a',
        remoteUrl: 'https://git.example.test/a.git',
        integrationBranch: 'dev',
        limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
      });
      const run = (await runs.claimNext(WORKER, T0))!;
      const snapshot = await secrets.put('{"docs":"fake-token-1"}', TOKENS);
      await runs.change(run.id, (held) =>
        held.recordMcpServers(
          WORKER,
          [{ name: 'docs', url: 'https://docs.example.com/mcp', token: 'fake-token-1' }],
          snapshot,
        ),
      );
      return { runId: run.id, snapshot };
    }

    it('are deleted with the snapshots of a Run that ended, and kept for one that goes on', async () => {
      const lost = await claimedWithTokens(PROJECT);
      const { staleBefore, failure } = LostWorkerRule.at(new Date(T0.getTime() + 61_000), 60);
      await runs.failStaleClaims(staleBefore, failure, failure, T0);
      const live = await claimedWithTokens(OTHER);

      await release.execute();

      expect(secrets.values.has(lost.snapshot)).toBe(false);
      expect(await runs.findMcpTokensSecret(lost.runId)).toBeNull();
      expect(secrets.values.has(live.snapshot)).toBe(true);
    });

    it('are kept while a Run stopped at the usage limit can resume, then deleted', async () => {
      const run = await claimedWithTokens(PROJECT);
      for (const [from, to] of [
        ['preparing', 'running'],
        ['running', 'failed'],
      ] as const) {
        await runs.transitionClaimed({
          runId: run.runId,
          workerId: WORKER,
          from,
          to,
          failure: to === 'failed' ? { code: 'usage_limit', detail: 'limit' } : null,
          cancelRequested: false,
          now: T0,
        });
      }

      now = new Date(T0.getTime() + 6 * DAY);
      await release.execute();
      expect(secrets.values.has(run.snapshot)).toBe(true);

      now = new Date(T0.getTime() + 7 * DAY + 1);
      await release.execute();
      expect(secrets.values.has(run.snapshot)).toBe(false);
    });

    it('are deleted when no Run references them once they are an hour old, and not before', async () => {
      const kept = await claimedWithTokens(PROJECT);
      const orphan = await secrets.put('{"x":"fake-token-orphan"}', TOKENS);
      const otherOwner = await secrets.put('key', { owner: 'mcp.server-token' });
      secrets.now += RUN_ENVIRONMENT_FILE_ORPHAN_AGE_MS;
      const young = await secrets.put('{"y":"fake-token-young"}', TOKENS);

      await release.execute();

      expect([...secrets.values.keys()].sort()).toEqual([kept.snapshot, otherOwner, young].sort());
      expect(secrets.values.has(orphan)).toBe(false);
    });
  });
});
