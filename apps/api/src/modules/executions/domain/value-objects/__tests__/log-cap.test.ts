import { describe, expect, it } from 'vitest';
import { LOG_TRUNCATED_NOTICE, LogCap } from '../log-cap.js';
import type { RunEvent } from '../run-event.js';

const AT = new Date('2026-11-15T12:00:00.000Z');
const event = (seq: number, text: string, kind: RunEvent['kind'] = 'output'): RunEvent => ({
  seq,
  at: AT,
  stepIndex: 1,
  kind,
  text,
  truncated: false,
});

describe('the per-Run log cap', () => {
  it('stores events while their text fits, counting UTF-8 bytes', () => {
    const plan = LogCap.of({ bytes: 0, truncated: false }).plan(
      [event(1, 'abc'), event(2, 'é')],
      5,
    );

    expect(plan.store).toEqual([event(1, 'abc'), event(2, 'é')]);
    expect(plan.state).toEqual({ bytes: 5, truncated: false });
  });

  it('replaces the first event that does not fit with one notice and drops the rest', () => {
    const plan = LogCap.of({ bytes: 2, truncated: false }).plan(
      [event(3, 'ab'), event(4, 'cd'), event(5, 'e')],
      5,
    );

    expect(plan.store).toEqual([
      event(3, 'ab'),
      {
        seq: 4,
        at: AT,
        stepIndex: 1,
        kind: 'notice',
        text: LOG_TRUNCATED_NOTICE,
        truncated: false,
      },
    ]);
    expect(plan.state).toEqual({ bytes: 4, truncated: true });
    expect(LOG_TRUNCATED_NOTICE).toMatch(/^log truncated/);
  });

  it('stores nothing more once the log is truncated', () => {
    const plan = LogCap.of({ bytes: 4, truncated: true }).plan([event(9, 'x')], 5);

    expect(plan.store).toEqual([]);
    expect(plan.state).toEqual({ bytes: 4, truncated: true });
  });

  it('always stores the markers of a Run step, without counting them, even after the cap', () => {
    const marker = (seq: number, kind: 'step_started' | 'step_finished') =>
      event(seq, 'Run step 2 started', kind);
    const capped = LogCap.of({ bytes: 4, truncated: true }).plan(
      [event(9, 'x'), marker(10, 'step_started'), marker(11, 'step_finished')],
      5,
    );
    expect(capped.store).toEqual([marker(10, 'step_started'), marker(11, 'step_finished')]);
    expect(capped.state).toEqual({ bytes: 4, truncated: true });

    const crossing = LogCap.of({ bytes: 2, truncated: false }).plan(
      [event(3, 'abcd'), marker(4, 'step_started'), event(5, 'e'), marker(6, 'step_finished')],
      5,
    );
    expect(crossing.store.map((stored) => [stored.seq, stored.kind])).toEqual([
      [3, 'notice'],
      [4, 'step_started'],
      [6, 'step_finished'],
    ]);
    expect(crossing.state).toEqual({ bytes: 2, truncated: true });
  });
});
