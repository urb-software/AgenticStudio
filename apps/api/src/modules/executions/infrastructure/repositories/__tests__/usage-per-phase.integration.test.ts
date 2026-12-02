import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Run } from '../../../domain/entities/run.js';
import { RUN_REPOSITORY, type RunRepository } from '../../../domain/repositories/run-repository.js';
import { PhaseUsage } from '../../../domain/value-objects/phase-usage.js';
import { RunUsage } from '../../../domain/value-objects/run-usage.js';
import type { StepUsageData } from '../../../domain/value-objects/step-usage.js';
import { UsageTotals } from '../../../domain/value-objects/usage-totals.js';
import { Task } from '../../../domain/value-objects/task.js';
import {
  phaseAgent,
  WORKFLOW_RECORD,
} from '../../../domain/entities/__tests__/workflow-run-fixtures.js';
import {
  DATABASE_CLIENT,
  type DatabaseClient,
} from '../../../../../platform/database/database.module.js';
import {
  startStudioApp,
  startStudioServices,
  type StudioServices,
} from '../../../../../__tests__/studio-test-app.js';

const NOW = new Date('2026-11-27T12:00:00.000Z');
const WORKER = randomUUID();
const WORKING_COPY = { runBranch: 'run/x', commits: [], hasUncommittedChanges: true };
const LIMITS = { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 40 };
const AVAILABLE = { workerAvailable: true, providerAvailable: true };

const priced = (n: number): StepUsageData => ({
  model: 'gpt-6.2-sol',
  inputTokens: 1000 * n,
  outputTokens: 100 * n,
  cacheReadTokens: 10 * n,
  cacheWriteTokens: 0,
  costMicroUsd: 5000 * n,
  costSource: 'price_table',
  pricesAsOf: '2026-12-01',
  sessionTotals: null,
});
const UNKNOWN_MODEL: StepUsageData = {
  ...priced(1),
  model: 'model-nobody-priced',
  costMicroUsd: null,
  costSource: 'none',
  pricesAsOf: null,
};

describe('Token usage per Phase, part and round (PostgreSQL + Redis via Testcontainers)', () => {
  let services: StudioServices;
  let app: INestApplication;
  const db = () => app.get<DatabaseClient>(DATABASE_CLIENT);
  const runs = () => app.get<RunRepository>(RUN_REPOSITORY);

  beforeAll(async () => {
    services = await startStudioServices();
    app = await startStudioApp(services.config);
  });

  beforeEach(async () => {
    await db().$executeRaw`TRUNCATE TABLE projects CASCADE`;
  });

  afterAll(async () => {
    await app?.close();
    await services?.stop();
  });

  /** Two work Phases, then a review that may send the work back. */
  async function workflowRun(): Promise<string> {
    const name = `Shop ${randomUUID()}`;
    const [project] = await db().$queryRaw<{ id: string }[]>`
      INSERT INTO projects (name, name_normalized) VALUES (${name}, ${name.toLowerCase()})
      RETURNING id`;
    const builder = phaseAgent('builder');
    const run = await runs().add(
      Run.start({
        id: randomUUID(),
        projectId: project!.id,
        provider: builder.provider,
        agent: builder,
        workflow: {
          record: {
            ...WORKFLOW_RECORD,
            items: [
              { id: 'build', kind: 'work', agent: 'builder' },
              { id: 'polish', kind: 'work', agent: 'polisher' },
              { id: 'check', kind: 'review', agent: 'reviewer' },
            ],
            sendBacks: 2,
          },
          phaseAgents: [builder, phaseAgent('polisher'), phaseAgent('reviewer', 'claude_code')],
        },
        task: Task.of('Add a health check'),
        startCommit: 'a'.repeat(40),
        remoteUrl: 'https://git.example.test/acme/shop.git',
        integrationBranch: 'dev',
        limits: LIMITS,
        now: NOW,
      }),
    );
    return run.id;
  }

  async function report(
    id: string,
    next: Parameters<Run['reportStep']>[5],
    usage?: StepUsageData,
    record: object = {},
  ) {
    expect((await runs().claimNext(WORKER, NOW))?.id).toBe(id);
    await runs().change(id, (run) => {
      run.reportState(WORKER, { state: 'running', failure: null }, NOW);
      run.reportStep(
        WORKER,
        {
          kind: 'start',
          result: { outcome: 'done', summary: 'Done.', ...record },
          sessionRef: 'session',
          ...record,
          ...(usage === undefined ? {} : { usage }),
        },
        WORKING_COPY,
        [],
        NOW,
        next,
      );
    });
  }

  const CHANGES = { verdict: 'changes_requested', findings: [{ text: 'Wrong.' }] };
  const APPROVED = { verdict: 'approved', findings: [] };

  /** Build, polish, a review that sends back; build and review again; then a Follow-up. */
  async function played(): Promise<string> {
    const id = await workflowRun();
    await report(id, { kind: 'phase', position: 1 }, priced(1));
    await report(id, { kind: 'phase', position: 2 }, UNKNOWN_MODEL);
    await report(id, { kind: 'send_back', position: 0 }, priced(2), CHANGES);
    // A step reported without figures; the work goes straight back to the review.
    await report(id, { kind: 'phase', position: 2 });
    await report(id, { kind: 'end' }, priced(4), APPROVED);
    await runs().change(id, (run) =>
      run.reportState(
        WORKER,
        { state: 'succeeded', failure: null, delivery: { outcome: 'none' } },
        NOW,
      ),
    );
    await runs().change(id, (run) => run.followUp('Add a test too.', NOW, AVAILABLE));
    await report(id, { kind: 'phase', position: 1 }, priced(5));
    return id;
  }

  it('stores the part and the round with each step, from the Run itself', async () => {
    const id = await played();

    const rows = await db().$queryRaw<
      { index: number; position: number; part: number; round: number }[]
    >`
      SELECT s.index, p.position, s.part, s.round FROM run_steps s
      JOIN run_phases p ON p.id = s.phase_id WHERE s.run_id = ${id}::uuid ORDER BY s.index`;
    expect(rows.map((row) => [row.position, row.part, row.round])).toEqual([
      [0, 0, 1],
      [1, 0, 1],
      [2, 0, 1],
      [0, 0, 2],
      [2, 0, 2],
      [0, 1, 1],
    ]);
  });

  it('adds a Phase up per round and per part, with no figures for a Phase not reached', async () => {
    const id = await played();
    const run = (await runs().findById(id))!;

    const usage = PhaseUsage.of(run.usageRecording, await runs().usageCells(id));

    expect(usage.round(0, 0, 1)!.totals.inputTokens).toBe(1000);
    expect(usage.round(0, 0, 2)!.totals.inputTokens).toBe(0);
    expect(usage.round(0, 0, 2)!.isComplete).toBe(false);
    expect(usage.round(0, 1, 1)!.totals.inputTokens).toBe(5000);
    expect(usage.phase(0)!.totals.inputTokens).toBe(6000);
    expect(usage.parts(0).map((part) => [part.part, part.rounds.length])).toEqual([
      [0, 2],
      [1, 1],
    ]);
    // The polish Phase ran once, on a model without a price.
    expect(usage.round(1, 0, 1)!.isComplete).toBe(true);
    expect(usage.round(1, 0, 1)!.isCostComplete).toBe(false);
    expect(usage.round(1, 1, 1)).toBeNull();
    expect(usage.parts(1).map((part) => part.part)).toEqual([0]);
    // The review ran twice in the first part, as its own rounds numbered them.
    expect(usage.rounds(2, 0).map((round) => round.round)).toEqual([1, 2]);
  });

  it('names the Run step each round began at: the Run-wide index, so rounds sort in time', async () => {
    const id = await played();
    const run = (await runs().findById(id))!;

    const usage = PhaseUsage.of(run.usageRecording, await runs().usageCells(id));

    // Steps 1..6 are build, polish, review, build again, review again, then the Follow-up's build.
    expect(usage.rounds(0, 0).map((round) => [round.round, round.firstStep, round.steps])).toEqual([
      [1, 1, 1],
      [2, 4, 1],
    ]);
    expect(usage.rounds(2, 0).map((round) => [round.round, round.firstStep])).toEqual([
      [1, 3],
      [2, 5],
    ]);
    expect(usage.rounds(0, 1).map((round) => [round.round, round.firstStep])).toEqual([[1, 6]]);
  });

  it('adds up to the same total whether the Run, the Phases or every cell are summed', async () => {
    const id = await played();
    const run = (await runs().findById(id))!;
    const cells = await runs().usageCells(id);
    const usage = PhaseUsage.of(run.usageRecording, cells);
    const runTotals = (await runs().usageTotals([id])).get(id);

    const ofRun = RunUsage.of(run.usageRecording, runTotals);
    const ofPhases = UsageTotals.of(
      [0, 1, 2].map((position) => usage.phase(position)!.totals),
    ).totals;
    const ofCells = UsageTotals.of(cells).totals;

    expect(ofPhases).toEqual(ofRun.totals);
    expect(ofCells).toEqual(ofRun.totals);
    expect(ofRun.totals.steps).toBe(6);
    expect(ofRun.totals.stepsWithFigures).toBe(5);
    expect(ofRun.isComplete).toBe(false);
    expect(RunUsage.of(run.usageRecording, ofPhases).estimatedCostUsd).toBe(ofRun.estimatedCostUsd);
  });

  it('keeps a step lost before it was stored with the Run: the Phases add up, the Run is incomplete', async () => {
    const id = await workflowRun();
    await report(id, { kind: 'phase', position: 1 }, priced(1));
    await db().$executeRaw`UPDATE runs SET steps_without_figures = 1 WHERE id = ${id}::uuid`;
    const run = (await runs().findById(id))!;

    const usage = PhaseUsage.of(run.usageRecording, await runs().usageCells(id));
    const ofRun = RunUsage.of(run.usageRecording, (await runs().usageTotals([id])).get(id));

    expect(usage.phase(0)!.isComplete).toBe(true);
    expect(usage.phase(0)!.totals.inputTokens).toBe(ofRun.totals.inputTokens);
    expect(ofRun.isComplete).toBe(false);
  });

  it('answers no cells for a Run that has not taken a step', async () => {
    const id = await workflowRun();

    await expect(runs().usageCells(id)).resolves.toEqual([]);
  });

  it('keeps a step stored without a part or a round in its Phase, in no part', async () => {
    const id = await workflowRun();
    const [phase] = await db().$queryRaw<{ id: string }[]>`
      SELECT id FROM run_phases WHERE run_id = ${id}::uuid AND position = 0`;
    await db().$executeRaw`
      INSERT INTO run_steps (run_id, phase_id, index, kind, result)
      VALUES (${id}::uuid, ${phase!.id}::uuid, 1, 'start', '{}'::jsonb)`;

    const cells = await runs().usageCells(id);

    expect(cells).toMatchObject([{ position: 0, part: null, round: null, steps: 1 }]);
    await expect(
      db().$executeRaw`
        INSERT INTO run_steps (run_id, phase_id, index, kind, result, part)
        VALUES (${id}::uuid, ${phase!.id}::uuid, 2, 'start', '{}'::jsonb, 0)`,
    ).rejects.toThrow();
  });
});
