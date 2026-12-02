/** How a Run step ended, as the Run's step list says it; the HTTP contract's list is this one. */
export const RUN_STEP_OUTCOMES = [
  'done',
  'question',
  'usage_limit',
  'failed',
  'timed_out',
  'cancelled',
  'working',
  'waiting',
  'not_recorded',
] as const;
export type RunStepOutcome = (typeof RUN_STEP_OUTCOMES)[number];
