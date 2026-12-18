import { Reach } from '../../../../../../platform/auth/reach.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeMergedRunPreviews } from '../../../ports/__tests__/fake-merged-run-previews.js';
import { inMemoryExecutions } from '../../../__tests__/in-memory-executions.js';
import { InMemoryRunLog } from '../../../ports/__tests__/in-memory-run-log.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { InMemoryMergeApprovalRepository } from '../../../../domain/repositories/__tests__/in-memory-merge-approval-repository.js';
import {
  phaseAgent,
  WORKFLOW_RECORD,
} from '../../../../domain/entities/__tests__/workflow-run-fixtures.js';
import { RetentionPolicy } from '../../../../domain/value-objects/retention-policy.js';
import type { RunEvent } from '../../../../domain/value-objects/run-event.js';
import { SEQUENTIAL_PLANS } from '../../../ports/__tests__/fake-workflow-plans.js';
import { ReportRunStepHandler } from '../../report-run-step/handler.js';
import { GetRunHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-12-01T10:00:00.000Z');
const WORKING_COPY = { runBranch: 'studio/run', commits: [], hasUncommittedChanges: true };
const LIMITS = { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 20 };
const minutes = (count: number) => new Date(T0.getTime() + count * 60_000);

describe('GetRunHandler runSteps for a Workflow Run', () => {
  let runs: InMemoryRunRepository;
  let log: InMemoryRunLog;
  let report: ReportRunStepHandler;
  let get: GetRunHandler;
  let runId: string;
  let seq = 0;

  const mark = (stepIndex: number, kind: 'step_started' | 'step_finished', at: Date): RunEvent => ({
    seq: ++seq,
    at,
    stepIndex,
    kind,
    text: `Run step ${stepIndex}`,
    truncated: false,
  });
  const claim = async () => {
    await runs.claimNext(WORKER, T0);
    await runs.change(runId, (run) =>
      run.reportState(WORKER, { state: 'running', failure: null }, T0),
    );
  };
  const reportStep = (
    outcome: 'done' | 'needs_input',
    usage?: { inputTokens: number; outputTokens: number },
  ) =>
    report.execute({
      runId,
      workerId: WORKER,
      kind: 'start',
      result: {
        outcome,
        summary: 'Reported.',
        ...(usage
          ? {
              usage: {
                model: 'gpt-5',
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
                reportedCostUsd: 0.25,
                ...usage,
              },
            }
          : {}),
        ...(outcome === 'needs_input'
          ? { question: { text: 'Which one?' }, sessionRef: 'session-q' }
          : { sessionRef: 'session-1' }),
      },
      workingCopy: WORKING_COPY,
    });
  const answer = async () => (await get.execute({ reach: Reach.all(), runId })).runSteps;

  beforeEach(async () => {
    seq = 0;
    runs = new InMemoryRunRepository();
    log = new InMemoryRunLog(runs);
    report = new ReportRunStepHandler(
      runs,
      { now: () => T0 },
      { forRun: () => Promise.resolve([]) },
      SEQUENTIAL_PLANS,
    );
    get = new GetRunHandler(
      runs,
      { now: () => T0 },
      { record: () => undefined, latest: () => undefined, lastSeen: () => undefined },
      inMemoryExecutions(runs).preparedFollowUps,
      { seconds: 60 },
      RetentionPolicy.of({
        days: 7,
        maxPerProject: 10,
        openPullRequestIdleDays: 30,
        hoursAfterPullRequestEnd: 24,
      }),
      { configured: true, allowFileRemotes: false },
      new InMemoryMergeApprovalRepository(),
      new FakeMergedRunPreviews(),
      log,
    );
    runId = (
      await runs.start({
        projectId: PROJECT,
        provider: 'codex',
        agent: phaseAgent('builder'),
        workflow: {
          record: WORKFLOW_RECORD,
          phaseAgents: [
            phaseAgent('builder'),
            phaseAgent('polisher', 'claude_code'),
            phaseAgent('finisher'),
          ],
        },
        task: 'x',
        startCommit: 'a',
        remoteUrl: 'https://git.example.test/a.git',
        limits: LIMITS,
        integrationBranch: 'dev',
      })
    ).id;
    await claim();
  });

  it('has no Run step before the Run took one', async () => {
    expect(await answer()).toEqual([]);
  });

  it('lists a stored step with its Phase, part, round and times, and the step in flight as working', async () => {
    await log.append(
      runId,
      WORKER,
      [mark(1, 'step_started', minutes(1)), mark(1, 'step_finished', minutes(4))],
      1_000_000,
      20,
    );
    await reportStep('done');
    await claim();
    await log.append(runId, WORKER, [mark(2, 'step_started', minutes(5))], 1_000_000, 20);

    expect(await answer()).toEqual([
      {
        index: 1,
        phase: 0,
        part: 0,
        round: 1,
        startedAt: minutes(1),
        finishedAt: minutes(4),
        durationMs: 3 * 60_000,
        outcome: 'done',
        usage: expect.objectContaining({ complete: false }),
      },
      {
        index: 2,
        startedAt: minutes(5),
        finishedAt: null,
        durationMs: null,
        outcome: 'working',
        usage: null,
      },
    ]);
  });

  it('carries what each step used: its own figures, none for a step with no row', async () => {
    await reportStep('needs_input', { inputTokens: 120, outputTokens: 30 });
    await claim();
    await reportStep('done');

    const [first, second] = await answer();

    expect(first!.usage).toMatchObject({
      inputTokens: 120,
      outputTokens: 30,
      estimatedCostUsd: 0.25,
      complete: true,
      costComplete: true,
    });
    expect(second!.usage).toMatchObject({ inputTokens: 0, complete: false });
  });

  it('lists no step beyond the Run’s step budget', async () => {
    const flood = Array.from({ length: 30 }, (_, i) => mark(i + 1, 'step_started', minutes(i)));
    await log.append(runId, WORKER, flood, 1_000_000, 20);

    expect((await answer()).map((step) => step.index)).toEqual([1, 2, 3, 4, 5]);
  });

  it('carries the step budget of the Run', async () => {
    expect((await get.execute({ reach: Reach.all(), runId })).stepBudget).toBe(5);
  });

  it('says a step that ended with a question asked one', async () => {
    await log.append(
      runId,
      WORKER,
      [mark(1, 'step_started', minutes(1)), mark(1, 'step_finished', minutes(2))],
      1_000_000,
      20,
    );
    await reportStep('needs_input');

    expect((await answer()).map((step) => [step.index, step.outcome])).toEqual([[1, 'question']]);
  });
});
