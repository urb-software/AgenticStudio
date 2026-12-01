import type { StepUsageTotals } from './step-usage-totals.js';

/** Whether a Run records Token usage, and how many of its steps stopped before figures came. */
export interface UsageRecording {
  readonly tracked: boolean;
  readonly stepsWithoutFigures: number;
}

/** A Run's Token usage as the operator sees it. */
export interface RunUsageView {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  /** The sum of the priced steps; `null` when none is priced. */
  readonly estimatedCostUsd: number | null;
  /** Every Run step reported figures. */
  readonly complete: boolean;
  /** Complete, and every step has a cost. */
  readonly costComplete: boolean;
  readonly pricesAsOf: string | null;
}

const NO_STEPS: StepUsageTotals = {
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

/** The sums of a Run's Run steps; a Run started before recording existed has none (`null`). */
export class RunUsage {
  static of(recording: UsageRecording, totals: StepUsageTotals | undefined): RunUsageView | null {
    if (!recording.tracked) return null;
    const sums = totals ?? NO_STEPS;
    const complete = recording.stepsWithoutFigures === 0 && sums.stepsWithFigures === sums.steps;
    return {
      inputTokens: sums.inputTokens,
      outputTokens: sums.outputTokens,
      cacheReadTokens: sums.cacheReadTokens,
      cacheWriteTokens: sums.cacheWriteTokens,
      estimatedCostUsd: sums.stepsWithCost === 0 ? null : sums.costMicroUsd / 1_000_000,
      complete,
      costComplete: complete && sums.stepsWithCost === sums.steps,
      pricesAsOf: sums.pricesAsOf,
    };
  }
}
