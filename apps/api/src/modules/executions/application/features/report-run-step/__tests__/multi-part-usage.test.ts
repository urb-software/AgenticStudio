import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { runView } from '../../../run-view.js';
import { SEQUENTIAL_PLANS } from '../../../ports/__tests__/fake-workflow-plans.js';
import { ReportRunStepHandler } from '../handler.js';

const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const WORKING_COPY = { runBranch: 'agent/x-r0', commits: [], hasUncommittedChanges: false };
const USAGE = {
  model: 'claude-sonnet-5-5',
  inputTokens: 1000,
  outputTokens: 500,
  cacheReadTokens: 2000,
  cacheWriteTokens: 0,
};

describe('Token usage across the parts of a Run', () => {
  let runs: InMemoryRunRepository;
  let handler: ReportRunStepHandler;
  let runId: string;

  const claimAndRun = async () => {
    await runs.claimNext(WORKER, T0);
    await runs.transitionClaimed({
      runId,
      workerId: WORKER,
      from: 'preparing',
      to: 'running',
      failure: null,
      cancelRequested: false,
      now: T0,
    });
  };
  const report = (index: number, result: object, kind: 'start' | 'resume') =>
    handler.execute({
      runId,
      workerId: WORKER,
      index,
      kind,
      result: { summary: 'x', usage: USAGE, ...result } as never,
      workingCopy: WORKING_COPY,
    });
  const state = (from: 'running', to: 'waiting_for_operator' | 'succeeded') =>
    runs.transitionClaimed({
      runId,
      workerId: WORKER,
      from,
      to,
      failure: null,
      ...(to === 'succeeded' ? { delivery: { outcome: 'none' as const } } : {}),
      cancelRequested: false,
      now: T0,
    });

  beforeEach(async () => {
    runs = new InMemoryRunRepository();
    handler = new ReportRunStepHandler(
      runs,
      { now: () => T0 },
      { forRun: () => Promise.resolve([]) },
      SEQUENTIAL_PLANS,
    );
    const started = await runs.start({
      projectId: '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e',
      provider: 'claude_code',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 50 },
      integrationBranch: 'dev',
    });
    runId = started.id;
  });

  it('adds the steps of the first part, an Answer and a Follow-up, in the Run answer', async () => {
    await claimAndRun();
    await report(
      1,
      {
        outcome: 'needs_input',
        question: { text: 'Which?' },
        sessionRef: 'session-1',
      },
      'start',
    );
    await state('running', 'waiting_for_operator');
    await runs.answer(runId, 'This one.', T0);

    await claimAndRun();
    await report(2, { outcome: 'done' }, 'resume');
    await state('running', 'succeeded');
    await runs.queueFollowUp(runId, 'And more.', T0);

    await claimAndRun();
    await report(3, { outcome: 'done' }, 'resume');
    await state('running', 'succeeded');

    const run = (await runs.findById(runId))!;
    const totals = (await runs.usageTotals([runId])).get(runId);
    expect(run.progress.followUpCount).toBe(1);
    expect(runView(run, { preparedFollowUp: false, usage: totals }).usage).toEqual({
      inputTokens: 3000,
      outputTokens: 1500,
      cacheReadTokens: 6000,
      cacheWriteTokens: 0,
      // 3 steps * (1000 * 2 + 500 * 10 + 2000 * 0.1) micro-USD
      estimatedCostUsd: 0.0216,
      complete: true,
      costComplete: true,
      pricesAsOf: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });
});
