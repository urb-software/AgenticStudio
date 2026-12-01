/** Whether a Run records Token usage, and how many of its steps stopped before figures came. */
export interface RunUsageRecording {
  readonly tracked: boolean;
  readonly stepsWithoutFigures: number;
}

/** What the stored Run steps of one Run add up to, as the repository sums them. */
export interface RunUsageTotals {
  readonly steps: number;
  readonly stepsWithFigures: number;
  readonly stepsWithCost: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly costMicroUsd: number;
  /** The newest price table date among the steps priced by a table; `null` for none. */
  readonly pricesAsOf: string | null;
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

const NO_STEPS: RunUsageTotals = {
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

/** The sums of a Run's Run steps; a Run started before recording existed has none. */
export class RunUsage {
  private constructor(
    private readonly recording: RunUsageRecording,
    private readonly sums: RunUsageTotals,
  ) {}

  /** `totals` is `undefined` for a Run without a stored step. */
  static of(recording: RunUsageRecording, totals: RunUsageTotals | undefined): RunUsage {
    return new RunUsage(recording, totals ?? NO_STEPS);
  }

  /** `null` for a Run started before Token usage was recorded ("not recorded"). */
  toView(): RunUsageView | null {
    if (!this.recording.tracked) return null;
    const { sums } = this;
    const complete =
      this.recording.stepsWithoutFigures === 0 && sums.stepsWithFigures === sums.steps;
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
