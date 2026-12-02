export type RunStepTimelineOutcome =
  | 'done'
  | 'question'
  | 'usage_limit'
  | 'failed'
  | 'timed_out'
  | 'cancelled'
  | 'working'
  | 'not_recorded';

export interface TimelineStep {
  index: number;
  /** Absent for a step with no stored row, which belongs to no Phase. */
  phase?: number;
  part?: number;
  round?: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  outcome: RunStepTimelineOutcome;
}
