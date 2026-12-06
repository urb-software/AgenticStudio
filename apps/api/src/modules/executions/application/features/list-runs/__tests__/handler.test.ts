import { describe, expect, it } from 'vitest';
import { inMemoryExecutions } from '../../../__tests__/in-memory-executions.js';
import { ListRunsHandler } from '../handler.js';

function setUp() {
  const executions = inMemoryExecutions();
  const handler = new ListRunsHandler(executions.runs, executions.preparedFollowUps);
  const start = (task: string, project: string, issueNumber?: number) =>
    executions.runs.start({
      projectId: project,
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
  return { handler, start };
}

const ONE = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const TWO = '9a8b7c6d-1111-4222-8333-444455556666';

describe('ListRunsHandler', () => {
  it('lists every Run newest first, each with the Issue it started from or null', async () => {
    const { handler, start } = setUp();
    const plain = await start('plain', ONE);
    const issued = await start('issued', TWO, 7);

    const listed = await handler.execute({});

    expect(listed.map((run) => run.id)).toEqual([issued!.id, plain!.id]);
    expect(listed.map((run) => run.issue?.number ?? null)).toEqual([7, null]);
  });

  it('narrows the list to the Runs of one Issue number across the Projects it lists', async () => {
    const { handler, start } = setUp();
    await start('other', ONE, 70);
    const first = await start('one', ONE, 7);
    await start('none', TWO);
    const second = await start('two', TWO, 7);

    const listed = await handler.execute({ issue: 7 });

    expect(listed.map((run) => run.id)).toEqual([second!.id, first!.id]);
    await expect(handler.execute({ issue: 8 })).resolves.toEqual([]);
  });
});
