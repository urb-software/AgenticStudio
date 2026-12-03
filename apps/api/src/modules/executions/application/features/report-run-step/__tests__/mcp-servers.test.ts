import { beforeEach, describe, expect, it } from 'vitest';
import type { Run } from '../../../../domain/entities/run.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { ReportRunStepHandler, type ReportRunStepInput } from '../handler.js';
import { SEQUENTIAL_PLANS } from '../../../ports/__tests__/fake-workflow-plans.js';

const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const WORKING_COPY = { runBranch: 'agent/x-r0', commits: [], hasUncommittedChanges: false };
const DOCS = { name: 'docs', url: 'https://docs.example.com/mcp' };

describe('ReportRunStepHandler with MCP servers', () => {
  let runs: InMemoryRunRepository;
  let handler: ReportRunStepHandler;
  let run: Run;

  const report = (result: Partial<ReportRunStepInput['result']>) =>
    handler.execute({
      runId: run.id,
      workerId: WORKER,
      index: 1,
      kind: 'start',
      result: { outcome: 'done', summary: 'Done.', ...result },
      workingCopy: WORKING_COPY,
    });

  const reachable = async () =>
    (await runs.findById(run.id))!.mcpServers.toData().map((server) => server.reachable);

  beforeEach(async () => {
    runs = new InMemoryRunRepository();
    handler = new ReportRunStepHandler(
      runs,
      { now: () => T0 },
      { forRun: () => Promise.resolve([]) },
      SEQUENTIAL_PLANS,
    );
    await runs.start({
      projectId: '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e',
      provider: 'claude_code',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 50 },
      integrationBranch: 'dev',
    });
    run = (await runs.claimNext(WORKER, T0))!;
    await runs.change(run.id, (preparing) => preparing.recordMcpServers(WORKER, [DOCS]));
    await runs.transitionClaimed({
      runId: run.id,
      workerId: WORKER,
      from: 'preparing',
      to: 'running',
      failure: null,
      cancelRequested: false,
      now: T0,
    });
  });

  it('keeps the reachability a step reported, and out of the stored result', async () => {
    await report({ mcpServers: [{ name: 'docs', status: 'connected' }] });

    expect(await reachable()).toEqual([true]);
    expect(runs.steps[0]!.step.result).toEqual({ outcome: 'done', summary: 'Done.' });
  });

  it('records a server that did not answer, and the Run goes on', async () => {
    await report({ mcpServers: [{ name: 'docs', status: 'failed' }] });

    expect(await reachable()).toEqual([false]);
    expect((await runs.findById(run.id))!.lifecycle.state).toBe('running');
  });

  it('ignores a name the Run does not have', async () => {
    await report({ mcpServers: [{ name: 'intruder', status: 'connected' }] });

    expect(await reachable()).toEqual([null]);
    expect((await runs.findById(run.id))!.mcpServers.forClaim()).toEqual([DOCS]);
  });

  it('keeps what it knew when a step says nothing of the servers', async () => {
    await report({ mcpServers: [{ name: 'docs', status: 'connected' }] });
    await handler.execute({
      runId: run.id,
      workerId: WORKER,
      index: 2,
      kind: 'resume',
      result: { outcome: 'done', summary: 'Again.' },
      workingCopy: WORKING_COPY,
    });

    expect(await reachable()).toEqual([true]);
  });
});
