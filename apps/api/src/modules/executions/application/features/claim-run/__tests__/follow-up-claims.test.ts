import { FakeProjectMcpServers } from '../../../ports/__tests__/fake-project-mcp-servers.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { InMemoryRunDiffRepository } from '../../../../domain/repositories/__tests__/in-memory-run-diff-repository.js';
import { InMemoryRunLog } from '../../../ports/__tests__/in-memory-run-log.js';
import { InMemorySecretStore } from '../../../ports/__tests__/in-memory-secret-store.js';
import { FakeProjectDirectory } from '../../../ports/__tests__/fake-project-directory.js';
import { SEQUENTIAL_PLANS } from '../../../ports/__tests__/fake-workflow-plans.js';
import {
  phaseAgent,
  WORKFLOW_COMMIT,
} from '../../../../domain/entities/__tests__/workflow-run-fixtures.js';
import type { RunWorkflowItem } from '../../../../domain/value-objects/run-workflow.js';
import { ClaimRunHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const T0 = new Date('2026-11-15T12:00:00.000Z');
const WORKING_COPY = { runBranch: 'studio/run', commits: [], hasUncommittedChanges: true };
const AVAILABLE = { workerAvailable: true, providerAvailable: true };

const ONE_WORK: RunWorkflowItem[] = [
  { id: 'build', kind: 'work', agent: 'builder' },
  { id: 'check', kind: 'review', agent: 'reviewer' },
];
const TWO_WORK: RunWorkflowItem[] = [
  { id: 'build', kind: 'work', agent: 'builder' },
  { id: 'polish', kind: 'work', agent: 'polisher' },
  { id: 'check', kind: 'review', agent: 'reviewer' },
];

describe('the claims of a Follow-up that carries the open findings', () => {
  let runs: InMemoryRunRepository;
  let handler: ClaimRunHandler;
  let runId: string;

  /** Every Phase ran, the review asked for changes, and the Run ended. */
  const notPassed = async (items: RunWorkflowItem[]) => {
    const phases = items.filter((item) => item.kind !== 'checkpoint');
    const agents = phases.map((item) => phaseAgent((item as { agent: string }).agent));
    runId = (
      await runs.start({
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
      })
    ).id;
    for (let position = 0; position < phases.length; position += 1) {
      const last = position === phases.length - 1;
      await handler.execute({ workerId: WORKER });
      await runs.change(runId, (run) => {
        run.reportState(WORKER, { state: 'running', failure: null }, T0);
        run.reportStep(
          WORKER,
          {
            kind: 'start',
            index: position + 1,
            result: { outcome: 'done', summary: last ? 'Close, not right.' : `Phase ${position}.` },
            sessionRef: `s-${position}`,
            ...(last
              ? {
                  verdict: 'changes_requested' as const,
                  findings: [{ text: 'Fix X.', file: 'a.ts' }],
                }
              : {}),
          },
          WORKING_COPY,
          [],
          T0,
          last ? { kind: 'end' } : { kind: 'phase', position: position + 1 },
        );
      });
    }
    await runs.change(runId, (run) =>
      run.reportState(
        WORKER,
        { state: 'succeeded', failure: null, delivery: { outcome: 'none' } },
        T0,
      ),
    );
  };

  const followUp = (text: string, findingsTo: number | undefined) =>
    runs.change(runId, (run) => {
      run.followUp(text, T0, AVAILABLE, undefined, {
        include: findingsTo !== undefined,
        target: findingsTo ?? null,
      });
    });

  beforeEach(() => {
    runs = new InMemoryRunRepository();
    const projectDirectory = new FakeProjectDirectory();
    projectDirectory.definitionsId = null;
    handler = new ClaimRunHandler(
      projectDirectory,
      runs,
      new InMemoryRunLog(runs),
      { now: () => T0 },
      { seconds: 60 },
      { forProject: () => Promise.resolve(null) },
      new InMemorySecretStore(),
      { releaseFor: () => Promise.resolve() },
      new InMemoryRunDiffRepository(),
      {
        describe: () => Promise.resolve({ status: 'found', skills: [] }),
        files: () => Promise.reject(new Error('not used')),
      },
      SEQUENTIAL_PLANS,
      new FakeProjectMcpServers(),
    );
  });

  it('hands the first work Phase the findings and the report, beside the operator text', async () => {
    await notPassed(ONE_WORK);
    await followUp('Mind the edges.', 0);

    const claimed = await handler.execute({ workerId: WORKER });

    expect(claimed).toMatchObject({
      handOut: { kind: 'resume', answer: 'Mind the edges.', reason: 'follow_up' },
      phase: {
        position: 0,
        followUp: { findings: [{ text: 'Fix X.', file: 'a.ts' }], report: 'Close, not right.' },
      },
    });
    expect(claimed?.phase).not.toHaveProperty('sendBack');
  });

  it('tells the Phase in Studio own words to address them when the text is empty', async () => {
    await notPassed(ONE_WORK);
    await followUp('', 0);

    const claimed = await handler.execute({ workerId: WORKER });

    expect(claimed?.handOut).toMatchObject({ kind: 'resume', reason: 'follow_up' });
    expect((claimed?.handOut as { answer: string }).answer).toMatch(/Address each open finding/);
  });

  it('hands them to the work Phase the review would send work back to, not to the first', async () => {
    await notPassed(TWO_WORK);
    await followUp('Mind the edges.', 1);

    const first = await handler.execute({ workerId: WORKER });
    expect(first?.phase).toMatchObject({ position: 0 });
    expect(first?.phase).not.toHaveProperty('followUp');

    await runs.change(runId, (run) => {
      run.reportState(WORKER, { state: 'running', failure: null }, T0);
      run.reportStep(
        WORKER,
        { kind: 'resume', index: 4, result: { outcome: 'done', summary: 'Again.' } },
        WORKING_COPY,
        [],
        T0,
        { kind: 'phase', position: 1 },
      );
    });
    const second = await handler.execute({ workerId: WORKER });

    expect(second).toMatchObject({
      handOut: { kind: 'next_phase', session: { reason: 'follow_up' } },
      phase: { position: 1, followUp: { findings: [{ text: 'Fix X.', file: 'a.ts' }] } },
    });
  });

  it('carries nothing when the Follow-up carried no findings', async () => {
    await notPassed(ONE_WORK);
    await followUp('Mind the edges.', undefined);

    const claimed = await handler.execute({ workerId: WORKER });

    expect(claimed?.phase).not.toHaveProperty('followUp');
  });
});
