import { randomUUID } from 'node:crypto';
import { createDatabaseClient, type DatabaseClient } from '@agentic-studio/database';
import { deployMigrations, deployMigrationsUpTo } from '@agentic-studio/database/migrations';
import { startPostgres, type TestService } from '@agentic-studio/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Run } from '../../../domain/entities/run.js';
import { defaultAgentOf } from '../../../domain/repositories/__tests__/in-memory-run-repository.js';
import { Task } from '../../../domain/value-objects/task.js';
import { PrismaRunRepository } from '../prisma-run-repository.js';

const BEFORE = '20261206100000_send_backs';

describe('Token usage per Run step (PostgreSQL via Testcontainers)', () => {
  let postgres: TestService;
  let db: DatabaseClient;
  let repository: PrismaRunRepository;
  let olderRun = '';

  async function project(): Promise<string> {
    const name = `Shop ${randomUUID()}`;
    const [row] = await db.$queryRaw<{ id: string }[]>`
      INSERT INTO projects (name, name_normalized) VALUES (${name}, ${name.toLowerCase()})
      RETURNING id`;
    return row!.id;
  }

  async function addRun(projectId: string): Promise<Run> {
    return repository.add(
      Run.start({
        id: randomUUID(),
        projectId,
        provider: 'codex',
        agent: defaultAgentOf('codex'),
        task: Task.of('Add a health check'),
        startCommit: 'a'.repeat(40),
        remoteUrl: 'https://git.example.test/a.git',
        integrationBranch: 'dev',
        limits: { stepMinutes: 60, maxSteps: 5, waitingDays: 14, maxTotalSteps: 20 },
        now: new Date(),
      }),
    );
  }

  async function addStep(runId: string, index: number, figures: object | null): Promise<void> {
    const [phase] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM run_phases WHERE run_id = ${runId}::uuid LIMIT 1`;
    const f = figures as {
      model: string;
      input: number;
      output: number;
      read: number;
      write: number;
      cost: number | null;
      source: string;
      asOf: string | null;
    } | null;
    if (f === null) {
      await db.$executeRaw`
        INSERT INTO run_steps (run_id, phase_id, index, kind, result)
        VALUES (${runId}::uuid, ${phase!.id}::uuid, ${index}, 'start', '{}'::jsonb)`;
      return;
    }
    await db.$executeRaw`
      INSERT INTO run_steps (run_id, phase_id, index, kind, result, usage_model,
        usage_input_tokens, usage_output_tokens, usage_cache_read_tokens, usage_cache_write_tokens,
        cost_micro_usd, cost_source, prices_as_of)
      VALUES (${runId}::uuid, ${phase!.id}::uuid, ${index}, 'start', '{}'::jsonb, ${f.model},
        ${f.input}, ${f.output}, ${f.read}, ${f.write}, ${f.cost}::bigint, ${f.source},
        ${f.asOf}::date)`;
  }

  beforeAll(async () => {
    postgres = await startPostgres();
    await deployMigrationsUpTo(postgres.url, BEFORE);
    db = createDatabaseClient(postgres.url);
    const [older] = await db.$queryRaw<{ id: string }[]>`
      INSERT INTO runs (project_id, provider, task, state, start_commit, remote_url,
        integration_branch, limit_step_minutes, limit_max_steps, limit_waiting_days)
      VALUES (${await project()}::uuid, 'codex', 'Older', 'queued', ${'a'.repeat(40)},
        'https://git.example.test/a.git', 'dev', 60, 5, 14)
      RETURNING id`;
    olderRun = older!.id;
    await deployMigrations(postgres.url);
    repository = new PrismaRunRepository(db);
  });

  afterAll(async () => {
    await db?.$disconnect();
    await postgres?.stop();
  });

  it('marks a Run that existed before the migration as not recording, and later ones as recording', async () => {
    const [before] = await db.$queryRaw<
      { usage_tracked: boolean; steps_without_figures: number }[]
    >`
      SELECT usage_tracked, steps_without_figures FROM runs WHERE id = ${olderRun}::uuid`;
    const run = await addRun(await project());

    expect(before).toEqual({ usage_tracked: false, steps_without_figures: 0 });
    expect(run.usageRecording).toEqual({ tracked: true, stepsWithoutFigures: 0 });
  });

  it('sums the steps of many Runs in one query, with steps without figures and unpriced ones', async () => {
    const owner = await project();
    const first = await addRun(owner);
    const second = await addRun(owner);
    const none = await addRun(owner);
    const priced = (n: number, source = 'price_table') => ({
      model: 'gpt-6.2-sol',
      input: 1000 * n,
      output: 100 * n,
      read: 10 * n,
      write: 0,
      cost: source === 'none' ? null : 5000 * n,
      source,
      asOf: source === 'price_table' ? '2026-12-01' : null,
    });
    await addStep(first.id, 1, priced(1));
    await addStep(first.id, 2, priced(2, 'cli'));
    await addStep(second.id, 1, priced(1, 'none'));
    await addStep(second.id, 2, null);

    const totals = await repository.usageTotals([first.id, second.id, none.id]);

    expect([...totals.keys()].sort()).toEqual([first.id, second.id].sort());
    expect(totals.get(first.id)).toEqual({
      steps: 2,
      stepsWithFigures: 2,
      stepsWithCost: 2,
      inputTokens: 3000,
      outputTokens: 300,
      cacheReadTokens: 30,
      cacheWriteTokens: 0,
      costMicroUsd: 15_000,
      pricesAsOf: '2026-12-01',
    });
    expect(totals.get(second.id)).toMatchObject({
      steps: 2,
      stepsWithFigures: 1,
      stepsWithCost: 0,
      costMicroUsd: 0,
      pricesAsOf: null,
    });
    await expect(repository.usageTotals([])).resolves.toEqual(new Map());
  });

  it('refuses figures that are set only in part, or a cost that does not match its source', async () => {
    const run = await addRun(await project());
    const [phase] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM run_phases WHERE run_id = ${run.id}::uuid LIMIT 1`;

    await expect(
      db.$executeRaw`
        INSERT INTO run_steps (run_id, phase_id, index, kind, result, usage_model)
        VALUES (${run.id}::uuid, ${phase!.id}::uuid, 1, 'start', '{}'::jsonb, 'm')`,
    ).rejects.toThrow();
    await expect(
      db.$executeRaw`
        INSERT INTO run_steps (run_id, phase_id, index, kind, result, usage_model,
          usage_input_tokens, usage_output_tokens, usage_cache_read_tokens,
          usage_cache_write_tokens, cost_micro_usd, cost_source)
        VALUES (${run.id}::uuid, ${phase!.id}::uuid, 2, 'start', '{}'::jsonb, 'm', 1, 1, 1, 1,
          5, 'none')`,
    ).rejects.toThrow();
    await expect(
      db.$executeRaw`
        INSERT INTO run_steps (run_id, phase_id, index, kind, result, usage_model,
          usage_input_tokens, usage_output_tokens, usage_cache_read_tokens,
          usage_cache_write_tokens, cost_source)
        VALUES (${run.id}::uuid, ${phase!.id}::uuid, 3, 'start', '{}'::jsonb, 'm', 1000000001, 1, 1,
          1, 'none')`,
    ).rejects.toThrow();
  });

  it('counts a step that was running when the sweep timed the Run out, once', async () => {
    const run = await addRun(await project());
    await db.$executeRaw`
      UPDATE runs SET state = 'running', started_at = now(), claimed_by = ${randomUUID()}::uuid,
        heartbeat_at = now(), step_started_at = now() - interval '3 hours'
      WHERE id = ${run.id}::uuid`;

    await repository.timeOutOverdueSteps(new Date(), 5);
    await repository.timeOutOverdueSteps(new Date(), 5);

    expect((await repository.findById(run.id))!.usageRecording).toEqual({
      tracked: true,
      stepsWithoutFigures: 1,
    });
  });

  it('counts a step that was running when its worker was lost', async () => {
    const run = await addRun(await project());
    await db.$executeRaw`
      UPDATE runs SET state = 'running', started_at = now(), claimed_by = ${randomUUID()}::uuid,
        heartbeat_at = now() - interval '1 hour', step_started_at = now() - interval '10 minutes'
      WHERE id = ${run.id}::uuid`;
    const failure = { code: 'worker_lost', detail: 'lost' } as never;

    await repository.failStaleClaims(new Date(), failure, failure, new Date());

    expect((await repository.findById(run.id))!.usageRecording.stepsWithoutFigures).toBe(1);
  });

  it('answers the session total of the latest step of the current Phase, and refuses part of one', async () => {
    const run = await addRun(await project());
    const [phase] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM run_phases WHERE run_id = ${run.id}::uuid LIMIT 1`;
    await expect(repository.previousSessionTotals(run.id)).resolves.toEqual({
      found: false,
      totals: null,
    });

    await db.$executeRaw`
      INSERT INTO run_steps (run_id, phase_id, index, kind, result, usage_model,
        usage_input_tokens, usage_output_tokens, usage_cache_read_tokens, usage_cache_write_tokens,
        cost_source, session_input_tokens, session_output_tokens, session_cache_read_tokens,
        session_cache_write_tokens)
      VALUES (${run.id}::uuid, ${phase!.id}::uuid, 1, 'start', '{}'::jsonb, 'm', 1, 2, 3, 0,
        'none', 10, 20, 30, 0)`;
    await expect(repository.previousSessionTotals(run.id)).resolves.toEqual({
      found: true,
      totals: { inputTokens: 10, outputTokens: 20, cacheReadTokens: 30, cacheWriteTokens: 0 },
    });
    // A step without figures may keep the raw total, so the next step can difference again.
    await db.$executeRaw`
      INSERT INTO run_steps (run_id, phase_id, index, kind, result, session_input_tokens,
        session_output_tokens, session_cache_read_tokens, session_cache_write_tokens)
      VALUES (${run.id}::uuid, ${phase!.id}::uuid, 3, 'resume', '{}'::jsonb, 7, 8, 9, 0)`;
    await expect(repository.previousSessionTotals(run.id)).resolves.toEqual({
      found: true,
      totals: { inputTokens: 7, outputTokens: 8, cacheReadTokens: 9, cacheWriteTokens: 0 },
    });
    await expect(
      db.$executeRaw`
        INSERT INTO run_steps (run_id, phase_id, index, kind, result, usage_model,
          usage_input_tokens, usage_output_tokens, usage_cache_read_tokens,
          usage_cache_write_tokens, cost_source, session_input_tokens)
        VALUES (${run.id}::uuid, ${phase!.id}::uuid, 2, 'resume', '{}'::jsonb, 'm', 1, 1, 1, 1,
          'none', 5)`,
    ).rejects.toThrow();
  });
});
