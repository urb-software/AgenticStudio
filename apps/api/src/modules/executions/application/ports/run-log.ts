import type { RunEvent } from '../../domain/value-objects/run-event.js';
import type { StepMarker } from '../../domain/value-objects/step-marker.js';

export const RUN_LOG = Symbol('RUN_LOG');

/** The per-Run cap is applied atomically (`LogCap.plan`) against concurrent appends. */
export interface RunLog {
  /**
   * Events arrive already redacted, cut and in seq order; stored seqs are ignored. Returns how many
   * were stored, or `null` if the worker does not hold the Run. After the cap only the markers
   * `LogMarkerBound` admits for `stepBudget` are stored.
   */
  append(
    runId: string,
    workerId: string,
    events: readonly RunEvent[],
    maxBytes: number,
    stepBudget: number,
  ): Promise<number | null>;

  /** 0 when none. */
  lastSeq(runId: string): Promise<number>;

  /** With `stepIndex`: only that Run step's events. An index the Run has no events for gives none. */
  listAfter(runId: string, after: number, limit: number, stepIndex?: number): Promise<RunEvent[]>;

  /** The newest `limit` `step_started` and `step_finished` events, in seq order, one query. */
  listStepMarkers(runId: string, limit: number): Promise<StepMarker[]>;
}
