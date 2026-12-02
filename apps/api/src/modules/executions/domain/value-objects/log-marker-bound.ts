import { CutText } from './cut-text.js';
import { RunEvent } from './run-event.js';

/**
 * What a Run's log still stores of a Run step's markers once the log reached its cap: a step the
 * Run may have, at most {@link LogMarkerBound.ATTEMPTS} attempts per step (a start only after the
 * finish before it), and a short text. Fresh for each batch.
 */
export class LogMarkerBound {
  static readonly TEXT_MAX_BYTES = 256;
  static readonly ATTEMPTS = 4;

  private constructor(
    private readonly stepBudget: number,
    private readonly counts: Map<number, { started: number; finished: number }>,
  ) {}

  /** `known` are the markers already stored for the Run. */
  static of(
    stepBudget: number,
    known: readonly { kind: string; stepIndex: number }[],
  ): LogMarkerBound {
    const bound = new LogMarkerBound(stepBudget, new Map());
    for (const { kind, stepIndex } of known)
      bound.count(stepIndex)[kind === 'step_started' ? 'started' : 'finished'] += 1;
    return bound;
  }

  private count(stepIndex: number) {
    let counts = this.counts.get(stepIndex);
    if (!counts) {
      counts = { started: 0, finished: 0 };
      this.counts.set(stepIndex, counts);
    }
    return counts;
  }

  /** The marker as it is stored, or `null` when it is dropped (any other event is). */
  admit(event: RunEvent): RunEvent | null {
    if (event.kind !== 'step_started' && event.kind !== 'step_finished') return null;
    const { stepIndex } = event;
    if (stepIndex < 1 || stepIndex > this.stepBudget) return null;
    const counts = this.count(stepIndex);
    const allowed =
      event.kind === 'step_started'
        ? counts.started < LogMarkerBound.ATTEMPTS && counts.started <= counts.finished
        : counts.finished < counts.started;
    if (!allowed) return null;
    counts[event.kind === 'step_started' ? 'started' : 'finished'] += 1;
    const cut = CutText.likeWorkerProtocol(event.text, LogMarkerBound.TEXT_MAX_BYTES);
    return RunEvent.restore({
      seq: event.seq,
      at: event.at,
      stepIndex,
      kind: event.kind,
      text: cut.text,
      truncated: event.truncated || cut.cut,
    });
  }
}
