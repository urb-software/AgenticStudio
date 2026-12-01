import { describe, expect, it } from 'vitest';
import type { StepUsageTotals } from '../../domain/repositories/run-repository.js';
import { Run } from '../../domain/entities/run.js';
import { runData } from '../../domain/entities/__tests__/run-fixtures.js';
import type { RunUsage } from '../../domain/value-objects/run-usage.js';
import { runView } from '../run-view.js';

const usageOf = (...args: Parameters<typeof RunUsage.of>) => {
  const [recording, totals] = args;
  const run = Run.restore(
    runData({
      state: 'queued',
      usageTracked: recording.tracked,
      stepsWithoutFigures: recording.stepsWithoutFigures,
    }),
  );
  return runView(run, { preparedFollowUp: false, usage: totals }).usage;
};

describe('RunUsage', () => {
  const totals: StepUsageTotals = {
    steps: 2,
    stepsWithFigures: 2,
    stepsWithCost: 2,
    inputTokens: 30,
    outputTokens: 20,
    cacheReadTokens: 10,
    cacheWriteTokens: 5,
    costMicroUsd: 1_500_000,
    pricesAsOf: '2026-12-01',
  };
  const tracked = { tracked: true, stepsWithoutFigures: 0 };

  it('is "not recorded" for a Run started before recording existed', () => {
    expect(usageOf({ tracked: false, stepsWithoutFigures: 0 }, totals)).toBeNull();
    expect(usageOf({ tracked: false, stepsWithoutFigures: 0 }, undefined)).toBeNull();
  });

  it('adds the steps up and marks a Run whose every step has figures and a cost complete', () => {
    expect(usageOf(tracked, totals)).toEqual({
      inputTokens: 30,
      outputTokens: 20,
      cacheReadTokens: 10,
      cacheWriteTokens: 5,
      estimatedCostUsd: 1.5,
      complete: true,
      costComplete: true,
      pricesAsOf: '2026-12-01',
    });
  });

  it('is empty but complete for a recorded Run without a step yet', () => {
    expect(usageOf(tracked, undefined)).toMatchObject({
      inputTokens: 0,
      estimatedCostUsd: null,
      complete: true,
      pricesAsOf: null,
    });
  });

  it('is incomplete when a step stopped before figures, or was reported without them', () => {
    expect(usageOf({ tracked: true, stepsWithoutFigures: 1 }, totals)).toMatchObject({
      complete: false,
      costComplete: false,
    });
    expect(usageOf(tracked, { ...totals, stepsWithFigures: 1, stepsWithCost: 1 })).toMatchObject({
      complete: false,
      costComplete: false,
      estimatedCostUsd: 1.5,
    });
  });

  it('has an incomplete cost, not an incomplete total, when a step has no price', () => {
    expect(usageOf(tracked, { ...totals, stepsWithCost: 1 })).toMatchObject({
      complete: true,
      costComplete: false,
      estimatedCostUsd: 1.5,
    });
    expect(
      usageOf(tracked, { ...totals, stepsWithCost: 0, costMicroUsd: 0, pricesAsOf: null }),
    ).toMatchObject({ estimatedCostUsd: null, costComplete: false, pricesAsOf: null });
  });
});
