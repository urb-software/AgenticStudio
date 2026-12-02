/** The outcomes a stored Run step result carries; the worker protocol's list is pinned to it. */
export const RUN_STEP_RESULT_OUTCOMES = ['done', 'needs_input'] as const;
export type RunStepResultOutcome = (typeof RUN_STEP_RESULT_OUTCOMES)[number];

export function isRunStepResultOutcome(value: unknown): value is RunStepResultOutcome {
  return (RUN_STEP_RESULT_OUTCOMES as readonly unknown[]).includes(value);
}
