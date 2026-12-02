import { CutText } from './cut-text.js';
import { RunEvent } from './run-event.js';

/**
 * What a Run's log still stores of a Run step's markers once the log reached its cap: a step the
 * Run may have, one marker of each kind per step, and a short text. Fresh for each batch.
 */
export class LogMarkerBound {
  static readonly TEXT_MAX_BYTES = 256;

  private constructor(
    private readonly stepBudget: number,
    private readonly seen: Set<string>,
  ) {}

  /** `known` are the markers already stored for the Run. */
  static of(
    stepBudget: number,
    known: readonly { kind: string; stepIndex: number }[],
  ): LogMarkerBound {
    return new LogMarkerBound(stepBudget, new Set(known.map(LogMarkerBound.keyOf)));
  }

  private static keyOf({ kind, stepIndex }: { kind: string; stepIndex: number }): string {
    return `${kind}/${stepIndex}`;
  }

  /** The marker as it is stored, or `null` when it is dropped (any other event is). */
  admit(event: RunEvent): RunEvent | null {
    if (event.kind !== 'step_started' && event.kind !== 'step_finished') return null;
    const { stepIndex } = event;
    if (stepIndex < 1 || stepIndex > this.stepBudget) return null;
    const key = LogMarkerBound.keyOf(event);
    if (this.seen.has(key)) return null;
    this.seen.add(key);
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
