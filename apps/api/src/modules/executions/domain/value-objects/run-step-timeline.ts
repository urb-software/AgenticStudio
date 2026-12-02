import type { RunFailureCode } from './run-failure-code.js';
import type { RunState } from './run-state.js';
import type { RunStepOutcome } from './run-step-outcome.js';
import type { RunStepResultOutcome } from './run-step-result-outcome.js';
import type { RunEventKind } from './run-event-kind.js';
import type { StepUsageTotals } from '../repositories/run-repository.js';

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
  /** What each stored step used, by step number; a step with no entry has no figures to show. */
  usage?: ReadonlyMap<number, StepUsageTotals>;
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
  /** The start and end of the step's last attempt. */
  startedAt: Date | null;
  finishedAt: Date | null;
  /** The closed attempts added up, without the time between them; `null` when none is closed. */
  durationMs: number | null;
  outcome: RunStepOutcome;
  /** `null` for a step with no stored row. */
  usage: StepUsageTotals | null;
}

/**
 * The Run steps of one Run: the union of the stored rows and the steps its log marks. A step cut by the
 * usage limit runs again under its number: its start and end are the last attempt's.
 */
export class RunStepTimeline {
  private constructor(private readonly facts: RunStepTimelineFacts) {}

  static of(facts: RunStepTimelineFacts): RunStepTimeline {
    return new RunStepTimeline(facts);
  }

  steps(): RunStepTimelineStep[] {
    const { run, placements, markers } = this.facts;
    const rows = new Map(placements.map((row) => [row.index, row]));
    const attempts = new Map<number, { startedAt: Date; finishedAt: Date | null }[]>();
    for (const marker of markers) {
      const list = attempts.get(marker.stepIndex) ?? [];
      attempts.set(marker.stepIndex, list);
      if (marker.kind === 'step_started') {
        list.push({ startedAt: marker.at, finishedAt: null });
      } else {
        const last = list.at(-1);
        if (last && last.finishedAt === null) last.finishedAt = marker.at;
      }
    }
    const valid = (index: number) => index >= 1 && index <= run.limit;
    const indexes = [...new Set([...rows.keys(), ...attempts.keys()])]
      .filter(valid)
      .sort((a, b) => a - b)
      .slice(-Math.max(0, run.limit));
    const latest = indexes.at(-1);
    return indexes.map((index) => {
      const row = rows.get(index);
      const list = attempts.get(index) ?? [];
      const last = list.at(-1);
      const closed = list.filter((attempt) => attempt.finishedAt !== null);
      return {
        index,
        ...(row === undefined ? {} : { phase: row.position }),
        ...(row?.part == null ? {} : { part: row.part }),
        ...(row?.round == null ? {} : { round: row.round }),
        startedAt: last?.startedAt ?? null,
        finishedAt: last?.finishedAt ?? null,
        durationMs:
          closed.length === 0
            ? null
            : closed.reduce(
                (sum, a) => sum + Math.max(0, a.finishedAt!.getTime() - a.startedAt.getTime()),
                0,
              ),
        outcome: row === undefined ? this.unstored(index === latest) : this.stored(row.reported),
        usage: this.facts.usage?.get(index) ?? null,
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
