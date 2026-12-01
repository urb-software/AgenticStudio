import type { StepUsageTotals } from '../repositories/run-repository.js';

const NONE: StepUsageTotals = {
  steps: 0,
  stepsWithFigures: 0,
  stepsWithCost: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costMicroUsd: 0,
  pricesAsOf: null,
};

/** Sums of Run steps: the one rule for a cell, a Phase and a Run. */
export class UsageTotals {
  private constructor(readonly totals: StepUsageTotals) {}

  /** Adds sums of Run steps up, the newest price date winning; none gives no figures at all. */
  static of(parts: readonly StepUsageTotals[]): UsageTotals {
    return new UsageTotals(
      parts.reduce<StepUsageTotals>(
        (sum, part) => ({
          steps: sum.steps + part.steps,
          stepsWithFigures: sum.stepsWithFigures + part.stepsWithFigures,
          stepsWithCost: sum.stepsWithCost + part.stepsWithCost,
          inputTokens: sum.inputTokens + part.inputTokens,
          outputTokens: sum.outputTokens + part.outputTokens,
          cacheReadTokens: sum.cacheReadTokens + part.cacheReadTokens,
          cacheWriteTokens: sum.cacheWriteTokens + part.cacheWriteTokens,
          costMicroUsd: sum.costMicroUsd + part.costMicroUsd,
          pricesAsOf:
            sum.pricesAsOf === null ||
            (part.pricesAsOf !== null && part.pricesAsOf > sum.pricesAsOf)
              ? part.pricesAsOf
              : sum.pricesAsOf,
        }),
        NONE,
      ),
    );
  }
}
