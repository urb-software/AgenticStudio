import type { StepUsageTotals } from '../repositories/run-repository.js';
import type { RunUsageRecording } from './run-usage-recording.js';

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

/** The sums of a Run's Run steps; a Run started before recording existed has none recorded. */
export class RunUsage {
  private constructor(
    private readonly recording: RunUsageRecording,
    readonly totals: StepUsageTotals,
  ) {}

  /** `totals` is `undefined` for a Run without a stored step. */
  static of(recording: RunUsageRecording, totals: StepUsageTotals | undefined): RunUsage {
    return new RunUsage(recording, totals ?? NO_STEPS);
  }

  /** `false` for a Run started before Token usage was recorded ("not recorded"). */
  get isRecorded(): boolean {
    return this.recording.tracked;
  }

  /** Every Run step reported figures. */
  get isComplete(): boolean {
    return (
      this.recording.stepsWithoutFigures === 0 && this.totals.stepsWithFigures === this.totals.steps
    );
  }

  /** Complete, and every Run step has a cost. */
  get isCostComplete(): boolean {
    return this.isComplete && this.totals.stepsWithCost === this.totals.steps;
  }

  /** The sum of the steps that have a cost; `null` when none has. */
  get estimatedCostUsd(): number | null {
    return this.totals.stepsWithCost === 0 ? null : this.totals.costMicroUsd / 1_000_000;
  }
}
