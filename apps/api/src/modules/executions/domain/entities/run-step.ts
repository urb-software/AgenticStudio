import type { RunStepData } from './run-step-data.js';
import type { StepUsageCounts, StepUsageData } from '../value-objects/step-usage.js';
import type { RunStepKind } from '../value-objects/run-step-kind.js';

/** One reported Run step: only the Run creates one ({@link Run.reportStep}). */
export class RunStep {
  private constructor(
    readonly index: number,
    readonly kind: RunStepKind,
    readonly result: unknown,
    readonly usage?: StepUsageData,
    readonly sessionTotals?: StepUsageCounts,
    /** The part of the Run (0 = the first run, then each Follow-up) and the round within it. */
    readonly part?: number,
    readonly round?: number,
  ) {}

  /** A step the Run just took, not stored yet. */
  static create(input: {
    index: number;
    kind: RunStepKind;
    result: unknown;
    usage?: StepUsageData | undefined;
    sessionTotals?: StepUsageCounts | undefined;
    part: number;
    round: number;
  }): RunStep {
    if (!Number.isInteger(input.index) || input.index < 1) {
      throw new TypeError(`A Run step's number starts at 1: ${input.index}`);
    }
    return new RunStep(
      input.index,
      input.kind,
      input.result,
      input.usage,
      input.sessionTotals,
      input.part,
      input.round,
    );
  }

  /** A step as storage holds it. */
  static restore(data: RunStepData): RunStep {
    return new RunStep(
      data.index,
      data.kind,
      data.result,
      data.usage,
      data.sessionTotals,
      data.part,
      data.round,
    );
  }
}
