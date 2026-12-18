import type { ReachableProjects } from '../../../../domain/value-objects/reachable-projects.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryRunLog } from '../../../ports/__tests__/in-memory-run-log.js';
import { InMemoryRunRepository } from '../../../../domain/repositories/__tests__/in-memory-run-repository.js';
import type { RunEvent } from '../../../../domain/value-objects/run-event.js';
import { RunNotFoundError } from '../../../../domain/errors/run-errors.js';
import { ListRunEventsHandler } from '../handler.js';

const PROJECT = '3f2b8c1e-4d5a-4b6c-9d7e-8f9a0b1c2d3e';
const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const AT = new Date('2026-12-01T10:00:00.000Z');

const event = (seq: number, stepIndex: number): RunEvent => ({
  seq,
  at: AT,
  stepIndex,
  kind: 'output',
  text: `line ${seq}`,
  truncated: false,
});

describe('ListRunEventsHandler', () => {
  let runs: InMemoryRunRepository;
  let log: InMemoryRunLog;
  let handler: ListRunEventsHandler;

  const startRun = async () => {
    const run = await runs.start({
      projectId: PROJECT,
      provider: 'codex',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 20 },
      integrationBranch: 'dev',
    });
    await runs.claimNext(WORKER, AT);
    await runs.change(run.id, (held) =>
      held.reportState(WORKER, { state: 'running', failure: null }, AT),
    );
    return run.id;
  };

  beforeEach(() => {
    runs = new InMemoryRunRepository();
    log = new InMemoryRunLog(runs);
    handler = new ListRunEventsHandler(runs, log);
  });

  it('reads only the events of the Run step asked for, with the same paging', async () => {
    const runId = await startRun();
    await log.append(
      runId,
      WORKER,
      [event(1, 1), event(2, 2), event(3, 1), event(4, 2), event(5, 1)],
      1_000_000,
      20,
    );

    const first = await handler.execute({
      reachableProjects: null,
      runId,
      after: 0,
      limit: 2,
      step: 1,
    });
    expect(first.events.map((stored) => stored.seq)).toEqual([1, 3]);
    expect(first.next).toBe(3);
    const rest = await handler.execute({
      reachableProjects: null,
      runId,
      after: 3,
      limit: 2,
      step: 1,
    });
    expect(rest.events.map((stored) => stored.seq)).toEqual([5]);
    expect(rest.next).toBeUndefined();
  });

  it('reads every event without a step, and nothing for a step the Run has no events for', async () => {
    const runId = await startRun();
    await log.append(runId, WORKER, [event(1, 1), event(2, 2)], 1_000_000, 20);

    expect(
      (await handler.execute({ reachableProjects: null, runId, after: 0, limit: 10 })).events,
    ).toHaveLength(2);
    expect(
      (await handler.execute({ reachableProjects: null, runId, after: 0, limit: 10, step: 9 }))
        .events,
    ).toEqual([]);
  });

  it('never reads the step of another Run through this Run', async () => {
    const mine = await startRun();
    await log.append(mine, WORKER, [event(1, 1)], 1_000_000, 20);
    const other = (
      await runs.start({
        projectId: '4a3c9d2f-5e6b-4c7d-8e9f-0a1b2c3d4e5f',
        provider: 'codex',
        task: 'y',
        startCommit: 'a',
        remoteUrl: 'https://git.example.test/b.git',
        limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 20 },
        integrationBranch: 'dev',
      })
    ).id;

    expect(
      (
        await handler.execute({
          reachableProjects: null,
          runId: other,
          after: 0,
          limit: 10,
          step: 1,
        })
      ).events,
    ).toEqual([]);
  });

  it('refuses an unknown Run, also with a step', async () => {
    await expect(
      handler.execute({ reachableProjects: null, runId: 'nope', after: 0, limit: 10, step: 1 }),
    ).rejects.toBeInstanceOf(RunNotFoundError);
  });
});

describe('ListRunEventsHandler reach', () => {
  it('answers a Run of a Project outside the reach like a missing Run', async () => {
    const runs = new InMemoryRunRepository();
    const log = new InMemoryRunLog(runs);
    const run = await runs.start({
      projectId: PROJECT,
      provider: 'codex',
      task: 'x',
      startCommit: 'a',
      remoteUrl: 'https://git.example.test/a.git',
      limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 20 },
      integrationBranch: 'dev',
    });
    const handler = new ListRunEventsHandler(runs, log);
    const ask = (reachableProjects: ReachableProjects) =>
      handler.execute({ reachableProjects, runId: run.id, after: 0, limit: 10 });

    await expect(ask(['other-project'])).rejects.toBeInstanceOf(RunNotFoundError);
    await expect(ask([])).rejects.toBeInstanceOf(RunNotFoundError);
    await expect(ask([PROJECT])).resolves.toEqual({ events: [] });
  });
});
