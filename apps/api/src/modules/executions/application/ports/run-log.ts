import type { RunEvent } from '../../domain/value-objects/run-event.js';
import type { StepMarker } from '../../domain/value-objects/run-step-timeline.js';

export const RUN_LOG = Symbol('RUN_LOG');

/** The per-Run cap is applied atomically (`LogCap.plan`) against concurrent appends. */
export interface RunLog {
  /**
   * The events arrive already redacted, cut and in seq order: the port does not redact. Events
   * whose seq is already stored are ignored. Returns how many were stored, or `null` if the worker
   * does not hold the Run.
   */
  append(
    runId: string,
    workerId: string,
    events: readonly RunEvent[],
    maxBytes: number,
  ): Promise<number | null>;

  /** 0 when none. */
  lastSeq(runId: string): Promise<number>;

  /** With `stepIndex`: only that Run step's events. An index the Run has no events for gives none. */
  listAfter(runId: string, after: number, limit: number, stepIndex?: number): Promise<RunEvent[]>;

  /** The `step_started` and `step_finished` events of every Run step, in seq order, one query. */
  listStepMarkers(runId: string): Promise<StepMarker[]>;
}
