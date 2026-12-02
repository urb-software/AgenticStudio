import { describe, expect, it } from 'vitest';
import type { StepUsageTotals, UsageCell } from '../../repositories/run-repository.js';
import { PhaseUsage } from '../phase-usage.js';
import { RunUsage } from '../run-usage.js';
import { UsageTotals } from '../usage-totals.js';

const TRACKED = { tracked: true, stepsWithoutFigures: 0 };

/** A cell of `steps` steps that all have figures and a price, unless said otherwise. */
function cell(
  position: number,
  part: number | null,
  round: number | null,
  patch: Partial<StepUsageTotals> & { firstStep?: number } = {},
): UsageCell {
  return {
    position,
    part,
    round,
    firstStep: 1,
    steps: 1,
    stepsWithFigures: 1,
    stepsWithCost: 1,
    inputTokens: 100,
    outputTokens: 10,
    cacheReadTokens: 5,
    cacheWriteTokens: 1,
    costMicroUsd: 2_000,
    pricesAsOf: '2026-12-01',
    ...patch,
  };
}

const WITHOUT_FIGURES = {
  stepsWithFigures: 0,
  stepsWithCost: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costMicroUsd: 0,
  pricesAsOf: null,
};
const UNPRICED = { stepsWithCost: 0, costMicroUsd: 0, pricesAsOf: null };

/** Build (0) and review (1) in two rounds, a Follow-up that ran both again, a Phase 2 not reached. */
const CELLS: UsageCell[] = [
  cell(0, 0, 1),
  cell(1, 0, 1, UNPRICED),
  cell(0, 0, 2, { steps: 2, stepsWithFigures: 1, ...{ stepsWithCost: 1 } }),
  cell(1, 0, 2, { ...WITHOUT_FIGURES }),
  cell(0, 1, 1, { pricesAsOf: '2026-12-05' }),
  cell(1, 1, 1),
];

describe('PhaseUsage', () => {
  const usage = PhaseUsage.of(TRACKED, CELLS);

  it('adds the parts and rounds of a Phase up', () => {
    const build = usage.phase(0)!;

    expect(build.totals.inputTokens).toBe(300);
    expect(build.totals.steps).toBe(4);
    expect(build.estimatedCostUsd).toBe(0.006);
    expect(build.totals.pricesAsOf).toBe('2026-12-05');
    expect(build.isComplete).toBe(false);
  });

  it('answers null, not zero, for a Phase without a Run step', () => {
    expect(usage.phase(2)).toBeNull();
    expect(usage.parts(2)).toEqual([]);
    expect(usage.round(2, 0, 1)).toBeNull();
  });

  it('answers null everywhere for a Run that does not record usage', () => {
    const none = PhaseUsage.of({ tracked: false, stepsWithoutFigures: 0 }, CELLS);

    expect([none.phase(0), none.parts(0), none.round(0, 0, 1)]).toEqual([null, [], null]);
  });

  it('keeps a cell whose steps all lack figures as zeros that are not complete', () => {
    const cellOfNothing = usage.round(1, 0, 2)!;

    expect(cellOfNothing.totals.inputTokens).toBe(0);
    expect(cellOfNothing.isComplete).toBe(false);
    expect(cellOfNothing.estimatedCostUsd).toBeNull();
  });

  it('keeps the price of a cell unknown when no step in it was priced', () => {
    const review = usage.round(1, 0, 1)!;

    expect(review.isComplete).toBe(true);
    expect(review.isCostComplete).toBe(false);
    expect(review.estimatedCostUsd).toBeNull();
  });

  it('lists the parts a Phase took a step in, each with its rounds, also when it had only one', () => {
    const parts = usage.parts(0);

    expect(parts.map((part) => [part.part, part.rounds.map((round) => round.round)])).toEqual([
      [0, [1, 2]],
      [1, [1]],
    ]);
    expect(parts[1]!.usage.totals.inputTokens).toBe(100);
  });

  it('gives each round the Run-wide index of its first Run step, and how many steps it took', () => {
    const ordered = PhaseUsage.of(TRACKED, [
      cell(0, 0, 1, { firstStep: 1 }),
      cell(1, 0, 1, { firstStep: 2 }),
      cell(0, 0, 2, { firstStep: 3, steps: 2 }),
      cell(0, 1, 1, { firstStep: 7 }),
    ]);

    expect(
      ordered
        .parts(0)
        .map((part) => part.rounds.map(({ round, firstStep, steps }) => [round, firstStep, steps])),
    ).toEqual([
      [
        [1, 1, 1],
        [2, 3, 2],
      ],
      [[1, 7, 1]],
    ]);
    expect(ordered.round(1, 0, 1)).toMatchObject({ totals: { steps: 1 } });
  });

  it('counts a step stored before parts were recorded in the Phase, in no part', () => {
    const older = PhaseUsage.of(TRACKED, [cell(0, null, null), cell(0, 0, 1)]);

    expect(older.phase(0)!.totals.steps).toBe(2);
    expect(older.parts(0).map((part) => part.part)).toEqual([0]);
  });

  it('adds up to the Run total: the Phases, and every cell, are the same sum', () => {
    const run = RunUsage.of(TRACKED, UsageTotals.of(CELLS).totals);
    const phases = [0, 1].map((position) => usage.phase(position)!.totals);
    const cells = CELLS.map(({ position, part, round, firstStep, ...totals }) => {
      void [position, part, round, firstStep];
      return totals;
    });

    expect(UsageTotals.of(phases).totals).toEqual(run.totals);
    expect(UsageTotals.of(cells).totals).toEqual(run.totals);
    expect(RunUsage.of(TRACKED, UsageTotals.of(phases).totals).isComplete).toBe(run.isComplete);
    expect(RunUsage.of(TRACKED, UsageTotals.of(phases).totals).estimatedCostUsd).toBe(
      run.estimatedCostUsd,
    );
  });
});

describe('a step lost before it was stored', () => {
  it('belongs to the Run: the Phases add up to its tokens, and only the Run is incomplete', () => {
    const lost = { tracked: true, stepsWithoutFigures: 1 };
    const cells = [cell(0, 0, 1), cell(1, 0, 1)];
    const usage = PhaseUsage.of(lost, cells);
    const run = RunUsage.of(lost, UsageTotals.of(cells).totals);

    expect([0, 1].map((position) => usage.phase(position)!.isComplete)).toEqual([true, true]);
    expect(
      UsageTotals.of([0, 1].map((position) => usage.phase(position)!.totals)).totals.inputTokens,
    ).toBe(run.totals.inputTokens);
    expect(run.isComplete).toBe(false);
  });
});

describe('UsageTotals.of', () => {
  it('has no steps, no price and no date for nothing', () => {
    expect(UsageTotals.of([]).totals).toMatchObject({
      steps: 0,
      pricesAsOf: null,
      costMicroUsd: 0,
    });
  });
});
