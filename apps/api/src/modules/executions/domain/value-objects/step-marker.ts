/** A `step_started` or `step_finished` log event, in log order. */
export interface StepMarker {
  stepIndex: number;
  kind: 'step_started' | 'step_finished';
  at: Date;
}
