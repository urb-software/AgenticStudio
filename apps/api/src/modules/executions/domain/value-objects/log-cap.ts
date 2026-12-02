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
   * The first event that does not fit becomes one {@link LOG_TRUNCATED_NOTICE}; it and every later
   * event are dropped. The markers of a Run step are tiny and bounded by the step limit: they are
   * always stored and never counted.
   */
  plan(events: readonly RunEvent[], maxBytes: number): { store: RunEvent[]; state: LogCapState } {
    const { state } = this;
    const store: RunEvent[] = [];
    let { bytes, truncated } = state;
    for (const event of events) {
      if (event.kind === 'step_started' || event.kind === 'step_finished') {
        store.push(event);
        continue;
      }
      if (truncated) continue;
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
