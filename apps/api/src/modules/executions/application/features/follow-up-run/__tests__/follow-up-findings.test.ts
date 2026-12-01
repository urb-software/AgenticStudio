import { beforeEach, describe, expect, it } from 'vitest';
import { EmptyFollowUpError, NoOpenFindingsError } from '../../../../domain/errors/run-errors.js';
import {
  phaseAgent,
  WORKFLOW_COMMIT,
} from '../../../../domain/entities/__tests__/workflow-run-fixtures.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import type { RunWorkflowItem } from '../../../../domain/value-objects/run-workflow.js';
import type { WorkerStatusData } from '../../../../domain/value-objects/worker-status-data.js';
import { inMemoryExecutions } from '../../../__tests__/in-memory-executions.js';
import { SEQUENTIAL_PLANS } from '../../../ports/__tests__/fake-workflow-plans.js';
import type { WorkerStatusStore } from '../../../ports/worker-status-store.js';
import { FollowUpRunHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-16T12:00:00.000Z');
const T1 = new Date('2026-11-16T12:30:00.000Z');
const WORKING_COPY = { runBranch: 'studio/run', commits: [], hasUncommittedChanges: true };

const ONE_WORK: RunWorkflowItem[] = [
  { id: 'build', kind: 'work', agent: 'builder' },
  { id: 'check', kind: 'review', agent: 'reviewer' },
];
const TWO_WORK: RunWorkflowItem[] = [
  { id: 'build', kind: 'work', agent: 'builder' },
  { id: 'polish', kind: 'work', agent: 'polisher' },
  { id: 'check', kind: 'review', agent: 'reviewer' },
];
const FINDINGS = [{ text: 'Wrong.', file: 'src/a.ts', line: 3 }, { text: 'Also wrong.' }];

class Workers implements WorkerStatusStore {
  private current: WorkerStatusData | undefined;
  record(status: WorkerStatusData): void {
    this.current = status;
  }
  latest(): WorkerStatusData | undefined {
    return this.current;
  }
  lastSeen(): Date | undefined {
    return T1;
  }
}

describe('a Follow-up that carries the open findings', () => {
  let runs: InMemoryRunRepository;
  let handler: FollowUpRunHandler;

  beforeEach(() => {
    runs = new InMemoryRunRepository();
    const workers = new Workers();
    workers.record({
      workerId: WORKER,
      runner: 'fake',
      providers: { claude_code: true, codex: true },
      reportedAt: T1,
    });
    const executions = inMemoryExecutions(runs);
    handler = new FollowUpRunHandler(
      runs,
      { now: () => T1 },
      workers,
      { seconds: 60 },
      executions.requests,
      executions.transactions,
      SEQUENTIAL_PLANS,
    );
  });

  /** Every Phase ran and the last review gave its Verdict; the Run ended and delivered nothing. */
  async function finished(items: RunWorkflowItem[], verdict: 'approved' | 'changes_requested') {
    const phases = items.filter((item) => item.kind !== 'checkpoint');
    const agents = phases.map((item) => phaseAgent((item as { agent: string }).agent));
    const started = await runs.start({
      projectId: PROJECT,
      provider: agents[0]!.provider,
      agent: agents[0]!,
      workflow: {
        record: { name: 'build-and-review', commit: WORKFLOW_COMMIT, items, sendBacks: 0 },
        phaseAgents: agents,
      },
      task: 'Add a health check',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 3, waitingDays: 14, maxTotalSteps: 20 },
      integrationBranch: 'dev',
    });
    for (let position = 0; position < phases.length; position += 1) {
      const last = position === phases.length - 1;
      await runs.claimNext(WORKER, T0);
      await runs.change(started.id, (run) => {
        run.reportState(WORKER, { state: 'running', failure: null }, T0);
        run.reportStep(
          WORKER,
          {
            kind: 'start',
            index: position + 1,
            result: { outcome: 'done', summary: last ? 'Close, not right.' : 'Built.' },
            sessionRef: `s-${position}`,
            ...(last
              ? { verdict, findings: verdict === 'approved' ? [] : FINDINGS.map((f) => ({ ...f })) }
              : {}),
          },
          WORKING_COPY,
          [],
          T0,
          last ? { kind: 'end' } : { kind: 'phase', position: position + 1 },
        );
      });
    }
    await runs.change(started.id, (run) =>
      run.reportState(
        WORKER,
        { state: 'succeeded', failure: null, delivery: { outcome: 'none' } },
        T0,
      ),
    );
    return started.id;
  }

  const handed = async (runId: string) =>
    (await runs.findById(runId))!.conversation.messages.findLast(
      (message) => message.kind === 'follow_up',
    );

  it('hands the last review its findings and report, taken from the stored Verdict', async () => {
    const runId = await finished(ONE_WORK, 'changes_requested');

    await handler.execute({ runId, text: 'Mind the edges.', includeOpenFindings: true });

    expect(await handed(runId)).toMatchObject({
      text: 'Mind the edges.',
      findings: { phase: 0, items: FINDINGS, report: 'Close, not right.' },
    });
  });

  it('carries them by default when the review did not pass', async () => {
    const runId = await finished(ONE_WORK, 'changes_requested');

    await handler.execute({ runId, text: 'Mind the edges.' });

    expect(await handed(runId)).toMatchObject({ findings: { phase: 0 } });
  });

  it('behaves as before when the operator clears the box', async () => {
    const runId = await finished(ONE_WORK, 'changes_requested');

    await handler.execute({ runId, text: 'Mind the edges.', includeOpenFindings: false });

    expect(await handed(runId)).not.toHaveProperty('findings');
  });

  it('accepts an empty text with the findings', async () => {
    const runId = await finished(ONE_WORK, 'changes_requested');

    await handler.execute({ runId, text: '', includeOpenFindings: true });

    expect(await handed(runId)).toMatchObject({ text: '', findings: { phase: 0 } });
  });

  it('accepts an empty text when the findings go along by default', async () => {
    const runId = await finished(ONE_WORK, 'changes_requested');

    await handler.execute({ runId, text: '' });

    expect(await handed(runId)).toMatchObject({ text: '', findings: { phase: 0 } });
  });

  it('refuses an empty text without the findings', async () => {
    const runId = await finished(ONE_WORK, 'changes_requested');

    await expect(
      handler.execute({ runId, text: '', includeOpenFindings: false }),
    ).rejects.toBeInstanceOf(EmptyFollowUpError);
    expect((await runs.findById(runId))!.currentPart).toBe(0);
  });

  it('goes to the work Phase the review sends work back to', async () => {
    const runId = await finished(TWO_WORK, 'changes_requested');

    await handler.execute({ runId, text: 'Mind the edges.' });

    expect(await handed(runId)).toMatchObject({ findings: { phase: 1 } });
  });

  it('is refused for a Run whose review passed, and is not the default there', async () => {
    const runId = await finished(ONE_WORK, 'approved');

    await expect(
      handler.execute({ runId, text: 'More.', includeOpenFindings: true }),
    ).rejects.toBeInstanceOf(NoOpenFindingsError);
    await handler.execute({ runId, text: 'More.' });

    expect(await handed(runId)).not.toHaveProperty('findings');
  });

  it('is refused for a Run started with an agent', async () => {
    const started = await runs.start({
      projectId: PROJECT,
      provider: 'claude_code',
      task: 'Add a health check',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 3, waitingDays: 14, maxTotalSteps: 20 },
      integrationBranch: 'dev',
    });
    await runs.claimNext(WORKER, T0);
    await runs.change(started.id, (run) => {
      run.reportState(WORKER, { state: 'running', failure: null }, T0);
      run.reportStep(
        WORKER,
        {
          kind: 'start',
          index: 1,
          result: { outcome: 'done', summary: 'Done.' },
          sessionRef: 's-0',
        },
        WORKING_COPY,
        [],
        T0,
      );
      run.reportState(
        WORKER,
        { state: 'succeeded', failure: null, delivery: { outcome: 'none' } },
        T0,
      );
    });

    await expect(
      handler.execute({ runId: started.id, text: 'More.', includeOpenFindings: true }),
    ).rejects.toBeInstanceOf(NoOpenFindingsError);
  });
});
