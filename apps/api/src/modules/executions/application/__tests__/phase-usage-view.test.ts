import { describe, expect, it } from 'vitest';
import { workflowRun } from '../../domain/entities/__tests__/workflow-run-fixtures.js';
import type { Run } from '../../domain/entities/run.js';
import type { UsageCell } from '../../domain/repositories/run-repository.js';
import { runView } from '../run-view.js';

const AT = new Date('2026-11-15T12:00:00.000Z');
const WORKER = '7d1f3a5c-9e2b-4c6d-8a0e-1b3d5f7a9c2e';
const AVAILABLE = { workerAvailable: true, providerAvailable: true };
const WORKING_COPY = { runBranch: 'studio/run', commits: [], hasUncommittedChanges: true };

function runPhase(run: Run, index: number, next: Parameters<Run['reportStep']>[5]): void {
  run.claimBy(WORKER, AT);
  run.reportState(WORKER, { state: 'running', failure: null }, AT);
  run.reportStep(
    WORKER,
    {
      kind: 'start',
      index,
      result: { outcome: 'done', summary: `Phase ${index} done.` },
      sessionRef: `session-${index}`,
    },
    WORKING_COPY,
    [],
    AT,
    next,
  );
}

function finished(): Run {
  const run = workflowRun(5);
  runPhase(run, 1, { kind: 'phase', position: 1 });
  runPhase(run, 2, { kind: 'phase', position: 2 });
  runPhase(run, 3, { kind: 'end' });
  run.reportState(WORKER, { state: 'succeeded', failure: null, delivery: { outcome: 'none' } }, AT);
  return run;
}

const cell = (position: number, part: number, round: number, firstStep = 1): UsageCell => ({
  position,
  part,
  round,
  firstStep,
  steps: 1,
  stepsWithFigures: 1,
  stepsWithCost: 1,
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costMicroUsd: 1_000_000,
  pricesAsOf: '2026-12-01',
});

describe('the Token usage a single-Run answer shows per Phase', () => {
  it('names each part as the first run, a Follow-up or a Bring up to date, in order', () => {
    const run = finished();
    run.followUp('Add a test too.', AT, AVAILABLE);
    runPhase(run, 4, { kind: 'phase', position: 1 });
    runPhase(run, 5, { kind: 'phase', position: 2 });
    runPhase(run, 6, { kind: 'end' });
    run.reportState(
      WORKER,
      { state: 'succeeded', failure: null, delivery: { outcome: 'none' } },
      AT,
    );
    run.followUp('', AT, { ...AVAILABLE }, 'bring_up_to_date');
    const cells = [cell(0, 0, 1), cell(0, 1, 1), cell(2, 0, 1), cell(2, 2, 1), cell(2, 2, 2)];

    const view = runView(run, { preparedFollowUp: false, usageCells: cells });

    expect(view.phaseUsage.map((phase) => phase.parts.map((part) => part.kind))).toEqual([
      ['first', 'follow_up'],
      [],
      ['first', 'bring_up_to_date'],
    ]);
    expect(view.phaseUsage[2]!.parts[1]!.rounds.map((round) => round.round)).toEqual([1, 2]);
    expect(view.phaseUsage[0]!.usage).toMatchObject({ inputTokens: 200, estimatedCostUsd: 2 });
  });

  it('lists the rounds of every part, with the Run step each began at, over a send-back and a Follow-up', () => {
    const run = finished();
    run.followUp('Add a test too.', AT, AVAILABLE);
    const cells = [
      cell(0, 0, 1, 1),
      cell(1, 0, 1, 2),
      cell(0, 0, 2, 3),
      cell(1, 0, 2, 4),
      cell(0, 1, 1, 5),
    ];

    const view = runView(run, { preparedFollowUp: false, usageCells: cells });

    const rounds = (position: number) =>
      view.phaseUsage[position]!.parts.map((part) =>
        part.rounds.map(({ round, firstStep, steps }) => [part.part, round, firstStep, steps]),
      );
    expect(rounds(0)).toEqual([
      [
        [0, 1, 1, 1],
        [0, 2, 3, 1],
      ],
      [[1, 1, 5, 1]],
    ]);
    expect(rounds(1)).toEqual([
      [
        [0, 1, 2, 1],
        [0, 2, 4, 1],
      ],
    ]);
  });

  it('has no figures, not zeros, for a Phase without a Run step', () => {
    const view = runView(finished(), { preparedFollowUp: false, usageCells: [cell(0, 0, 1)] });

    expect(view.phaseUsage.map((phase) => phase.usage === null)).toEqual([false, true, true]);
  });

  it('gives the rounds of the current part their figures, for the Phase to show beside its results', () => {
    const run = finished();
    const view = runView(run, {
      preparedFollowUp: false,
      usageCells: [cell(0, 0, 1), cell(0, 0, 2)],
    });

    expect(view.phaseUsage[0]!.currentRounds.map((round) => round.round)).toEqual([1, 2]);
  });

  it('leaves the Phases of a list of Runs without any', () => {
    expect(runView(finished(), { preparedFollowUp: false }).phaseUsage).toEqual([]);
  });
});
