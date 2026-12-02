import { describe, expect, it } from 'vitest';
import { LOG_TRUNCATED_NOTICE, LogCap } from '../log-cap.js';
import { LogMarkerBound } from '../log-marker-bound.js';
import type { RunEvent } from '../run-event.js';

const bound = (budget = 10, known: { kind: string; stepIndex: number }[] = []) =>
  LogMarkerBound.of(budget, known);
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
      bound(),
    );

    expect(plan.store).toEqual([event(1, 'abc'), event(2, 'é')]);
    expect(plan.state).toEqual({ bytes: 5, truncated: false });
  });

  it('replaces the first event that does not fit with one notice and drops the rest', () => {
    const plan = LogCap.of({ bytes: 2, truncated: false }).plan(
      [event(3, 'ab'), event(4, 'cd'), event(5, 'e')],
      5,
      bound(),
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
    const plan = LogCap.of({ bytes: 4, truncated: true }).plan([event(9, 'x')], 5, bound());

    expect(plan.store).toEqual([]);
    expect(plan.state).toEqual({ bytes: 4, truncated: true });
  });

  describe('the markers of a Run step', () => {
    const marker = (
      seq: number,
      kind: 'step_started' | 'step_finished',
      stepIndex = 1,
      text = `Run step ${stepIndex}`,
    ): RunEvent => ({ ...event(seq, text, kind), stepIndex });
    const capped = () => LogCap.of({ bytes: 4, truncated: true });

    it('counts like any event before the cap', () => {
      const plan = LogCap.of({ bytes: 0, truncated: false }).plan(
        [marker(1, 'step_started'), marker(2, 'step_finished')],
        100,
        bound(),
      );

      expect(plan.state).toEqual({ bytes: 20, truncated: false });
    });

    it('stores a marker of a plausible step after the cap without counting it', () => {
      const plan = capped().plan(
        [event(9, 'x'), marker(10, 'step_started', 2), marker(11, 'step_finished', 2)],
        5,
        bound(),
      );

      expect(plan.store.map((stored) => [stored.seq, stored.kind])).toEqual([
        [10, 'step_started'],
        [11, 'step_finished'],
      ]);
      expect(plan.state).toEqual({ bytes: 4, truncated: true });
    });

    it('keeps storing them in the batch that reaches the cap, after its notice', () => {
      const plan = LogCap.of({ bytes: 2, truncated: false }).plan(
        [
          event(3, 'abcd'),
          marker(4, 'step_started', 2),
          event(5, 'e'),
          marker(6, 'step_finished', 2),
        ],
        5,
        bound(),
      );

      expect(plan.store.map((stored) => [stored.seq, stored.kind])).toEqual([
        [3, 'notice'],
        [4, 'step_started'],
        [6, 'step_finished'],
      ]);
    });

    it('drops, after the cap, a marker of a step beyond the Run’s step budget or below 1', () => {
      const plan = capped().plan(
        [
          marker(10, 'step_started', 11),
          marker(11, 'step_started', 2_147_483_647),
          marker(12, 'step_started', 0),
          marker(13, 'step_started', 10),
        ],
        5,
        bound(10),
      );

      expect(plan.store.map((stored) => stored.seq)).toEqual([13]);
    });

    it('admits a repeat start only after the step’s finish, up to four attempts', () => {
      const attempt = (seq: number, stepIndex = 3) => [
        marker(seq, 'step_started', stepIndex),
        marker(seq + 1, 'step_finished', stepIndex),
      ];
      const plan = capped().plan(
        [
          marker(10, 'step_started', 3),
          marker(11, 'step_started', 3),
          marker(12, 'step_finished', 3),
          marker(13, 'step_finished', 3),
          ...attempt(14),
          ...attempt(16),
          ...attempt(18),
          ...attempt(20),
        ],
        5,
        bound(),
      );

      // The repeats of an open or closed attempt are dropped; the fifth attempt is too.
      expect(plan.store.map((stored) => stored.seq)).toEqual([10, 12, 14, 15, 16, 17, 18, 19]);
    });

    it('counts the markers already stored for the step', () => {
      const plan = capped().plan(
        [marker(14, 'step_started', 4), marker(15, 'step_finished', 4)],
        5,
        bound(10, [
          { kind: 'step_started', stepIndex: 4 },
          { kind: 'step_finished', stepIndex: 4 },
          { kind: 'step_started', stepIndex: 4 },
          { kind: 'step_finished', stepIndex: 4 },
          { kind: 'step_started', stepIndex: 4 },
          { kind: 'step_finished', stepIndex: 4 },
          { kind: 'step_started', stepIndex: 4 },
          { kind: 'step_finished', stepIndex: 4 },
        ]),
      );

      expect(plan.store).toEqual([]);
    });

    it('drops a finish of a step that was never started', () => {
      expect(capped().plan([marker(10, 'step_finished', 2)], 5, bound()).store).toEqual([]);
    });

    it('cuts the text of a marker after the cap to 256 bytes and says so', () => {
      const [stored] = capped().plan(
        [marker(10, 'step_started', 1, `${'é'.repeat(8 * 1024)}`)],
        5,
        bound(),
      ).store;

      expect(Buffer.byteLength(stored!.text)).toBeLessThanOrEqual(256);
      expect(stored!.truncated).toBe(true);
    });

    it('bounds a flood after the cap to four attempts per step of the budget', () => {
      const flood = Array.from({ length: 5000 }, (_, i) =>
        marker(
          100 + i,
          Math.floor(i / 40) % 2 === 0 ? 'step_started' : 'step_finished',
          (i % 40) + 1,
          'x'.repeat(16_384),
        ),
      );

      const plan = capped().plan(flood, 5, bound(10));

      expect(plan.store).toHaveLength(80);
      expect(plan.store.every((stored) => Buffer.byteLength(stored.text) <= 256)).toBe(true);
    });
  });
});
