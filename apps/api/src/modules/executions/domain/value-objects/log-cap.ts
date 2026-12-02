import type { LogMarkerBound } from './log-marker-bound.js';
import { RunEvent } from './run-event.js';

export const LOG_TRUNCATED_NOTICE =
  "log truncated: the Run's log reached its size limit; later output is not stored";

export interface LogCapState {
  bytes: number;
  truncated: boolean;
}

const utf8Length = (text: string) => Buffer.byteLength(text, 'utf8');

export class LogCap {
  private constructor(readonly state: LogCapState) {}

  static of(state: LogCapState): LogCap {
    return new LogCap({ ...state });
  }

  /**
   * The first event that does not fit becomes one {@link LOG_TRUNCATED_NOTICE}; later events are
   * dropped, except the markers of a Run step that `markers` admits: they carry the times of the
   * steps, are tiny and bounded, and are not counted.
   */
  plan(
    events: readonly RunEvent[],
    maxBytes: number,
    markers: LogMarkerBound,
  ): { store: RunEvent[]; state: LogCapState } {
    const store: RunEvent[] = [];
    let { bytes, truncated } = this.state;
    for (const event of events) {
      if (truncated) {
        const admitted = markers.admit(event);
        if (admitted) store.push(admitted);
        continue;
      }
      const size = utf8Length(event.text);
      if (bytes + size > maxBytes) {
        store.push(
          RunEvent.restore({
            seq: event.seq,
            at: event.at,
            stepIndex: event.stepIndex,
            kind: 'notice',
            text: LOG_TRUNCATED_NOTICE,
            truncated: false,
          }),
        );
        truncated = true;
        continue;
      }
      bytes += size;
      store.push(event);
    }
    return { store, state: { bytes, truncated } };
  }
}
