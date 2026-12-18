import { Reach } from '../../../../../../platform/auth/reach.js';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectRepositories } from '../../../../../projects/contracts/index.js';
import {
  DefinitionsProjectRunError,
  RunProjectNotFoundError,
} from '../../../../domain/errors/run-errors.js';
import { inMemoryExecutions } from '../../../__tests__/in-memory-executions.js';
import { FakeProjectRepositories } from '../../../__tests__/fake-project-repositories.js';
import { FakeProjectDirectory } from '../../../ports/__tests__/fake-project-directory.js';
import { ListProjectRunsHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';

function setUp(answer: Awaited<ReturnType<ProjectRepositories['startPointFor']>>) {
  const kinds = new FakeProjectDirectory();
  const executions = inMemoryExecutions();
  const repositories = new FakeProjectRepositories();
  const startPointFor = vi.fn<ProjectRepositories['startPointFor']>(() => Promise.resolve(answer));
  repositories.startPointFor = startPointFor;
  const handler = new ListProjectRunsHandler(
    kinds,
    executions.runs,
    repositories,
    executions.preparedFollowUps,
  );
  return { kinds, executions, startPointFor, handler };
}

describe('ListProjectRunsHandler', () => {
  it('lists the Runs of an ordinary Project', async () => {
    const { executions, handler } = setUp({ status: 'no_repository' });
    await executions.runs.start({
      projectId: PROJECT,
      provider: 'claude_code',
      task: 'Add a health check',
      startCommit: 'a'.repeat(40),
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
      integrationBranch: 'dev',
    });

    await expect(handler.execute({ reach: Reach.all(), projectId: PROJECT })).resolves.toHaveLength(
      1,
    );
  });

  it('shows each Run its own Token usage, read for all of them in one query', async () => {
    const { executions, handler } = setUp({ status: 'no_repository' });
    const start = (task: string) =>
      executions.runs.start({
        projectId: PROJECT,
        provider: 'claude_code',
        task,
        startCommit: 'a'.repeat(40),
        remoteUrl: 'https://git.example.test/a.git',
        limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
        integrationBranch: 'dev',
      });
    const [first, second] = [await start('first'), await start('second')];
    executions.runs.steps.push({
      runId: first!.id,
      index: 1,
      step: {
        kind: 'start',
        result: {},
        usage: {
          model: 'claude-sonnet-5-5',
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          costMicroUsd: 70,
          costSource: 'price_table',
          pricesAsOf: '2026-12-01',
          sessionTotals: null,
        },
      },
    });
    const totals = vi.spyOn(executions.runs, 'usageTotals');

    const listed = await handler.execute({ reach: Reach.all(), projectId: PROJECT });

    expect(totals).toHaveBeenCalledTimes(1);
    expect(listed.find((run) => run.id === first!.id)!.usage).toMatchObject({
      inputTokens: 10,
      estimatedCostUsd: 0.00007,
      complete: true,
    });
    expect(listed.find((run) => run.id === second!.id)!.usage).toMatchObject({
      inputTokens: 0,
      estimatedCostUsd: null,
    });
  });

  it('narrows the list to the Runs of one Issue, exact on the recorded number', async () => {
    const { executions, handler } = setUp({ status: 'no_repository' });
    const start = (task: string, issueNumber?: number, projectId = PROJECT) =>
      executions.runs.start({
        projectId,
        provider: 'claude_code',
        task,
        startCommit: 'a'.repeat(40),
        remoteUrl: 'https://git.example.test/a.git',
        limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
        integrationBranch: 'dev',
        ...(issueNumber === undefined
          ? {}
          : {
              issue: {
                number: issueNumber,
                title: 'T',
                url: `https://github.com/acme/shop/issues/${issueNumber}`,
              },
            }),
      });
    await start('plain');
    const twelve = await start('twelve', 12);
    await start('one hundred twenty', 120);
    const again = await start('twelve again', 12);
    await start('elsewhere', 12, '9a8b7c6d-1111-4222-8333-444455556666');

    const listed = await handler.execute({ reach: Reach.all(), projectId: PROJECT, issue: 12 });

    expect(listed.map((run) => run.id)).toEqual([again!.id, twelve!.id]);
    expect(listed[0]!.issue).toEqual({
      number: 12,
      title: 'T',
      url: 'https://github.com/acme/shop/issues/12',
      comments: { count: 0, authors: [] },
    });
    await expect(
      handler.execute({ reach: Reach.all(), projectId: PROJECT, issue: 13 }),
    ).resolves.toEqual([]);
    await expect(handler.execute({ reach: Reach.all(), projectId: PROJECT })).resolves.toHaveLength(
      4,
    );
  });

  it('refuses the definitions Repository before it reads anything else', async () => {
    const { kinds, startPointFor, handler } = setUp({ status: 'no_repository' });
    kinds.kind = 'definitions';

    await expect(
      handler.execute({ reach: Reach.all(), projectId: PROJECT }),
    ).rejects.toBeInstanceOf(DefinitionsProjectRunError);
    expect(startPointFor).not.toHaveBeenCalled();
  });

  it('rejects an unknown project', async () => {
    const { handler } = setUp({ status: 'project_not_found' });

    await expect(
      handler.execute({ reach: Reach.all(), projectId: PROJECT }),
    ).rejects.toBeInstanceOf(RunProjectNotFoundError);
  });
});

describe('ListProjectRunsHandler reach', () => {
  it('answers a Project outside the reach like an unknown one, a definitions Project too', async () => {
    const { kinds, executions, startPointFor, handler } = setUp({ status: 'no_repository' });
    await executions.runs.start({
      projectId: PROJECT,
      provider: 'claude_code',
      task: 'x',
      startCommit: 'a'.repeat(40),
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
      integrationBranch: 'dev',
    });
    kinds.kind = 'definitions';

    await expect(
      handler.execute({ reach: Reach.listed([]), projectId: PROJECT }),
    ).rejects.toBeInstanceOf(RunProjectNotFoundError);
    expect(startPointFor).not.toHaveBeenCalled();
    await expect(
      handler.execute({ reach: Reach.all(), projectId: PROJECT }),
    ).rejects.toBeInstanceOf(DefinitionsProjectRunError);
  });

  it('lists the Runs of a Project in the reach', async () => {
    const { executions, handler } = setUp({ status: 'no_repository' });
    await executions.runs.start({
      projectId: PROJECT,
      provider: 'claude_code',
      task: 'x',
      startCommit: 'a'.repeat(40),
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
      integrationBranch: 'dev',
    });
    await expect(
      handler.execute({ reach: Reach.listed([PROJECT]), projectId: PROJECT }),
    ).resolves.toHaveLength(1);
  });
});
