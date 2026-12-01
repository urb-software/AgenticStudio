import type { RunStepKind } from '../value-objects/run-step-kind.js';
import type { StepUsageCounts, StepUsageData } from '../value-objects/step-usage.js';

/** What a Run step is restored from. */
export interface RunStepData {
  /** The step's number within its Run, from 1, in report order. */
  readonly index: number;
  readonly kind: RunStepKind;
  /** The structured result, as validated JSON (redacted before it is stored). */
  readonly result: unknown;
  /** What the CLI reported for the step; absent for a step reported without figures. */
  readonly usage?: StepUsageData | undefined;
  /** The session total of a step recorded without figures, so the next step can difference. */
  readonly sessionTotals?: StepUsageCounts | undefined;
  /** Absent for a step stored before parts and rounds were recorded. */
  readonly part?: number | undefined;
  readonly round?: number | undefined;
}
