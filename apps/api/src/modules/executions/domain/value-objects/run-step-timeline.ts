import type { StepPlacement } from '../repositories/run-repository.js';
import type { RunFailureCode } from './run-failure-code.js';
import type { StepMarker } from './step-marker.js';
import type { RunStepTimelineOutcome, TimelineStep } from './timeline-step.js';
import type { RunState } from './run-state.js';

interface Facts {
  run: { state: RunState; failureCode: RunFailureCode | null; limit: number };
  placements: readonly StepPlacement[];
  markers: readonly StepMarker[];
}

/**
 * The Run steps of one Run: the union of the stored rows and the steps its log marks. Times are
 * those of the step's last attempt (a step cut by the usage limit runs again under its number).
 */
export class RunStepTimeline {
  private constructor(private readonly facts: Facts) {}

  static of(facts: Facts): RunStepTimeline {
    return new RunStepTimeline(facts);
  }

  steps(): TimelineStep[] {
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
      .slice(0, run.limit);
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

  private stored(reported: StepPlacement['reported']): RunStepTimelineOutcome {
    if (reported === 'done') return 'done';
    return reported === 'needs_input' ? 'question' : 'not_recorded';
  }

  /** A step with no row: still working, or ended by what ended the Run, or lost. */
  private unstored(inFlight: boolean): RunStepTimelineOutcome {
    const { state, failureCode } = this.facts.run;
    if (!inFlight) return 'not_recorded';
    if (state === 'preparing' || state === 'running') return 'working';
    if (state === 'cancelled' || state === 'timed_out') return state;
    if (state === 'failed') return failureCode === 'usage_limit' ? 'usage_limit' : 'failed';
    return 'not_recorded';
  }
}
