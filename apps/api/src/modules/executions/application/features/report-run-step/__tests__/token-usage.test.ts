import { beforeEach, describe, expect, it } from 'vitest';
import type { Run } from '../../../../domain/entities/run.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { ReportRunStepHandler, type ReportRunStepInput } from '../handler.js';
import { SEQUENTIAL_PLANS } from '../../../ports/__tests__/fake-workflow-plans.js';

const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const WORKING_COPY = { runBranch: 'agent/x-r0', commits: [], hasUncommittedChanges: false };
const COUNTS = { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 };

describe('ReportRunStepHandler with Token usage', () => {
  let runs: InMemoryRunRepository;
  let handler: ReportRunStepHandler;
  let run: Run;

  const report = (result: Partial<ReportRunStepInput['result']>, index = 1) =>
    handler.execute({
      runId: run.id,
      workerId: WORKER,
      index,
      kind: 'start',
      result: { outcome: 'done', summary: 'Done.', ...result },
      workingCopy: WORKING_COPY,
    });

  beforeEach(async () => {
    runs = new InMemoryRunRepository();
    handler = new ReportRunStepHandler(
      runs,
      { now: () => T0 },
      { forRun: () => Promise.resolve(['known-secret-value']) },
      SEQUENTIAL_PLANS,
    );
    await runs.start({
      projectId: '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e',
      provider: 'codex',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 50 },
      integrationBranch: 'dev',
    });
    run = (await runs.claimNext(WORKER, T0))!;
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

  it('prices the step from the table when the CLI reports no cost, and keeps usage out of the result', async () => {
    await report({ usage: { model: 'claude-sonnet-5-5', ...COUNTS } });

    expect(runs.steps[0]!.step.result).toEqual({ outcome: 'done', summary: 'Done.' });
    expect(runs.steps[0]!.step.usage).toMatchObject({
      model: 'claude-sonnet-5-5',
      ...COUNTS,
      costMicroUsd: 7200,
      costSource: 'price_table',
    });
    expect(runs.steps[0]!.step.usage!.pricesAsOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("takes the CLI's own cost over the table's", async () => {
    await report({ usage: { model: 'claude-sonnet-5-5', ...COUNTS, reportedCostUsd: 0.5 } });

    expect(runs.steps[0]!.step.usage).toMatchObject({
      costMicroUsd: 500_000,
      costSource: 'cli',
      pricesAsOf: null,
    });
  });

  it('stores tokens and no cost for a model without a price', async () => {
    await report({ usage: { model: 'not-in-the-table', ...COUNTS } });

    expect(runs.steps[0]!.step.usage).toMatchObject({
      ...COUNTS,
      costMicroUsd: null,
      costSource: 'none',
      pricesAsOf: null,
    });
  });

  it('stores a step reported without usage as a step without figures', async () => {
    await report({});

    expect(runs.steps[0]!.step.usage).toBeUndefined();
    const totals = (await runs.usageTotals([run.id])).get(run.id)!;
    expect(totals).toMatchObject({ steps: 1, stepsWithFigures: 0 });
  });

  it('counts every step of the Run in its totals, an answered one too', async () => {
    await report({ usage: { model: 'claude-sonnet-5-5', ...COUNTS } }, 1);
    await report({ usage: { model: 'claude-sonnet-5-5', ...COUNTS } }, 2);

    expect((await runs.usageTotals([run.id])).get(run.id)).toMatchObject({
      steps: 2,
      stepsWithFigures: 2,
      stepsWithCost: 2,
      inputTokens: 2000,
      outputTokens: 1000,
      cacheReadTokens: 4000,
      costMicroUsd: 14_400,
    });
  });

  it('never stores a re-sent step twice, so its figures are not counted twice', async () => {
    await report({ usage: { model: 'claude-sonnet-5-5', ...COUNTS } }, 1);
    await report({ usage: { model: 'claude-sonnet-5-5', ...COUNTS } }, 1);

    expect((await runs.usageTotals([run.id])).get(run.id)).toMatchObject({
      steps: 1,
      inputTokens: 1000,
    });
  });

  it('changes neither the Run state nor its step count beyond the step itself', async () => {
    await report({ usage: { model: 'claude-sonnet-5-5', ...COUNTS } });
    const after = await runs.findById(run.id);

    expect(after!.lifecycle.state).toBe('running');
    expect(after!.progress.stepCount).toBe(1);
  });
});
