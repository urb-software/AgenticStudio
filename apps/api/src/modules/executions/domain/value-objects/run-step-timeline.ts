import type { RunFailureCode } from './run-failure-code.js';
import type { RunState } from './run-state.js';
import type { RunStepOutcome } from './run-step-outcome.js';
import type { RunStepResultOutcome } from './run-step-result-outcome.js';
import type { RunEventKind } from './run-event-kind.js';

export interface RunStepTimelineFacts {
  run: {
    state: RunState;
    failureCode: RunFailureCode | null;
    /** The most Run steps the Run may have; the newest are kept when it has more. */
    limit: number;
  };
  /** The stored Run steps. */
  placements: readonly {
    index: number;
    /** The position of the Phase the step was taken in. */
    position: number;
    /** `null` for a step stored before parts and rounds were recorded. */
    part: number | null;
    round: number | null;
    /** The outcome of the stored result; `null` when it is not one of these. */
    reported: RunStepResultOutcome | null;
  }[];
  /** The `step_started` and `step_finished` log events, in log order. */
  markers: readonly {
    stepIndex: number;
    kind: Extract<RunEventKind, 'step_started' | 'step_finished'>;
    at: Date;
  }[];
}

export interface RunStepTimelineStep {
  index: number;
  /** Absent for a step with no stored row, which belongs to no Phase. */
  phase?: number;
  part?: number;
  round?: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  outcome: RunStepOutcome;
}

/**
 * The Run steps of one Run: the union of the stored rows and the steps its log marks. Times are
 * those of the step's last attempt (a step cut by the usage limit runs again under its number).
 */
export class RunStepTimeline {
  private constructor(private readonly facts: RunStepTimelineFacts) {}

  static of(facts: RunStepTimelineFacts): RunStepTimeline {
    return new RunStepTimeline(facts);
  }

  steps(): RunStepTimelineStep[] {
    const { run, placements, markers } = this.facts;
    const rows = new Map(placements.map((row) => [row.index, row]));
    const times = new Map<number, { startedAt: Date; finishedAt: Date | null }>();
    for (const marker of markers) {
      if (marker.stepIndex < 1) continue;
      if (marker.kind === 'step_started') {
        times.set(marker.stepIndex, { startedAt: marker.at, finishedAt: null });
      } else {
        const attempt = times.get(marker.stepIndex);
        if (attempt) attempt.finishedAt = marker.at;
      }
    }
    const indexes = [...new Set([...rows.keys(), ...times.keys()])]
      .sort((a, b) => a - b)
      .slice(-Math.max(0, run.limit));
    const latest = indexes.at(-1);
    return indexes.map((index) => {
      const row = rows.get(index);
      const attempt = times.get(index);
      return {
        index,
        ...(row === undefined ? {} : { phase: row.position }),
        ...(row?.part == null ? {} : { part: row.part }),
        ...(row?.round == null ? {} : { round: row.round }),
        startedAt: attempt?.startedAt ?? null,
        finishedAt: attempt?.finishedAt ?? null,
        outcome: row === undefined ? this.unstored(index === latest) : this.stored(row.reported),
      };
    });
  }

  private stored(reported: RunStepResultOutcome | null): RunStepOutcome {
    if (reported === 'done') return 'done';
    return reported === 'needs_input' ? 'question' : 'not_recorded';
  }

  /** A step with no row: working, waiting for a worker to run it again, ended with the Run, or lost. */
  private unstored(inFlight: boolean): RunStepOutcome {
    const { state, failureCode } = this.facts.run;
    if (!inFlight) return 'not_recorded';
    if (state === 'preparing' || state === 'running') return 'working';
    if (state === 'queued') return 'waiting';
    if (state === 'cancelled' || state === 'timed_out') return state;
    if (state === 'failed') return failureCode === 'usage_limit' ? 'usage_limit' : 'failed';
    return 'not_recorded';
  }
}
