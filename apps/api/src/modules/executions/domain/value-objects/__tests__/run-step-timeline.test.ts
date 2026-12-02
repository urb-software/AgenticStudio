import { describe, expect, it } from 'vitest';
import { RunStepTimeline, type RunStepTimelineFacts } from '../run-step-timeline.js';

type StepMarker = RunStepTimelineFacts['markers'][number];
type StepPlacement = RunStepTimelineFacts['placements'][number];
type StepUsageTotals =
  NonNullable<RunStepTimelineFacts['usage']> extends ReadonlyMap<number, infer T> ? T : never;

const at = (minute: number, second = 0) => new Date(Date.UTC(2026, 11, 1, 10, minute, second));
const started = (stepIndex: number, when: Date): StepMarker => ({
  stepIndex,
  kind: 'step_started',
  at: when,
});
const finished = (stepIndex: number, when: Date): StepMarker => ({
  stepIndex,
  kind: 'step_finished',
  at: when,
});
const NO_USAGE: StepUsageTotals = {
  steps: 1,
  stepsWithFigures: 0,
  stepsWithCost: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costMicroUsd: 0,
  pricesAsOf: null,
};
const placed = (
  index: number,
  position: number,
  part: number | null,
  round: number | null,
  reported: StepPlacement['reported'] = 'done',
): StepPlacement => ({ index, position, part, round, reported });

const RUNNING = { state: 'running', failureCode: null, limit: 20 } as const;

describe('RunStepTimeline', () => {
  it('lists the steps of a Workflow Run with a send-back and a Follow-up, oldest first', () => {
    const steps = RunStepTimeline.of({
      run: { state: 'succeeded', failureCode: null, limit: 20 },
      placements: [
        placed(1, 0, 0, 1, 'needs_input'),
        placed(2, 0, 0, 1),
        placed(3, 1, 0, 1),
        placed(4, 0, 0, 2),
        placed(5, 1, 0, 2),
        placed(6, 0, 1, 1),
      ],
      markers: [
        started(1, at(0)),
        finished(1, at(1)),
        started(2, at(13)),
        finished(2, at(15, 30)),
        started(3, at(16)),
        finished(3, at(17)),
        started(4, at(17, 10)),
        finished(4, at(19)),
        started(5, at(19, 5)),
        finished(5, at(20)),
        started(6, at(50)),
        finished(6, at(52)),
      ],
    }).steps();

    expect(
      steps.map(({ index, phase, part, round, outcome }) => [index, phase, part, round, outcome]),
    ).toEqual([
      [1, 0, 0, 1, 'question'],
      [2, 0, 0, 1, 'done'],
      [3, 1, 0, 1, 'done'],
      [4, 0, 0, 2, 'done'],
      [5, 1, 0, 2, 'done'],
      [6, 0, 1, 1, 'done'],
    ]);
    expect(steps[0]).toMatchObject({ startedAt: at(0), finishedAt: at(1) });
  });

  it('leaves out the Phase, part and round of a step with no stored row', () => {
    const [step] = RunStepTimeline.of({
      run: RUNNING,
      placements: [],
      markers: [started(1, at(0))],
    }).steps();

    expect(step).toEqual({
      index: 1,
      startedAt: at(0),
      finishedAt: null,
      durationMs: null,
      outcome: 'working',
      usage: null,
    });
  });

  it('leaves out the part and round of a row stored before they were recorded', () => {
    const [step] = RunStepTimeline.of({
      run: { state: 'succeeded', failureCode: null, limit: 20 },
      placements: [placed(1, 2, null, null)],
      markers: [],
    }).steps();

    expect(step).toEqual({
      index: 1,
      phase: 2,
      startedAt: null,
      finishedAt: null,
      durationMs: null,
      outcome: 'done',
      usage: null,
    });
  });

  it.each([
    ['cancelled', null, 'cancelled'],
    ['timed_out', null, 'timed_out'],
    ['failed', 'usage_limit', 'usage_limit'],
    ['failed', 'agent_failed', 'failed'],
    ['queued', null, 'waiting'],
    ['succeeded', null, 'not_recorded'],
    ['waiting_for_operator', null, 'not_recorded'],
  ] as const)(
    'ends the step in flight of a %s Run (%s) as %s, and an earlier one as not recorded',
    (state, failureCode, outcome) => {
      const steps = RunStepTimeline.of({
        run: { state, failureCode, limit: 20 },
        placements: [],
        markers: [started(1, at(0)), started(2, at(5))],
      }).steps();

      expect(steps.map((step) => step.outcome)).toEqual(['not_recorded', outcome]);
    },
  );

  it('says working only for the latest step of a Run that is held by a worker', () => {
    const steps = RunStepTimeline.of({
      run: { state: 'preparing', failureCode: null, limit: 20 },
      placements: [placed(1, 0, 0, 1)],
      markers: [started(1, at(0)), finished(1, at(1)), started(2, at(2)), started(3, at(3))],
    }).steps();

    expect(steps.map((step) => step.outcome)).toEqual(['done', 'not_recorded', 'working']);
  });

  it('carries what each stored step used, and none for a step with no row', () => {
    const used = { ...NO_USAGE, stepsWithFigures: 1, inputTokens: 120, outputTokens: 30 };
    const steps = RunStepTimeline.of({
      run: RUNNING,
      placements: [placed(1, 0, 0, 1, 'done')],
      usage: new Map([[1, used]]),
      markers: [started(1, at(0)), finished(1, at(1)), started(2, at(2))],
    }).steps();

    expect(steps.map((step) => step.usage)).toEqual([used, null]);
  });

  it('takes the last attempt of a step that ran again after a resume', () => {
    const [step] = RunStepTimeline.of({
      run: { state: 'succeeded', failureCode: null, limit: 20 },
      placements: [placed(1, 0, 0, 1)],
      markers: [started(1, at(0)), started(1, at(30)), finished(1, at(32))],
    }).steps();

    expect(step).toMatchObject({ startedAt: at(30), finishedAt: at(32) });
  });

  it('adds up the attempts of a step that ran again, leaving out the time between them', () => {
    const [step] = RunStepTimeline.of({
      run: { state: 'succeeded', failureCode: null, limit: 20 },
      placements: [placed(1, 0, 0, 1)],
      markers: [started(1, at(0)), finished(1, at(1)), started(1, at(30)), finished(1, at(33))],
    }).steps();

    expect(step).toMatchObject({ startedAt: at(30), finishedAt: at(33), durationMs: 4 * 60_000 });
  });

  it('gives the duration of the closed attempts while the last one works, and none without one', () => {
    const working = RunStepTimeline.of({
      run: RUNNING,
      placements: [],
      markers: [started(1, at(0)), finished(1, at(2)), started(1, at(30))],
    }).steps()[0];
    expect(working).toMatchObject({ outcome: 'working', finishedAt: null, durationMs: 2 * 60_000 });

    const open = RunStepTimeline.of({
      run: RUNNING,
      placements: [],
      markers: [started(1, at(0))],
    }).steps();
    expect(open[0]!.durationMs).toBeNull();
  });

  it('never gives a negative duration for a finish the worker clock put before its start', () => {
    const [step] = RunStepTimeline.of({
      run: { state: 'succeeded', failureCode: null, limit: 20 },
      placements: [placed(1, 0, 0, 1)],
      markers: [started(1, at(10)), finished(1, at(5)), started(1, at(30)), finished(1, at(32))],
    }).steps();

    expect(step!.durationMs).toBe(2 * 60_000);
  });

  it('ignores a step number outside 1 to the limit, so it cannot push out a real step', () => {
    const steps = RunStepTimeline.of({
      run: { state: 'running', failureCode: null, limit: 3 },
      placements: [],
      markers: [
        started(1, at(0)),
        started(2, at(1)),
        started(1_000_000_000, at(2)),
        started(0, at(3)),
      ],
    }).steps();

    expect(steps.map((step) => step.index)).toEqual([1, 2]);
    expect(steps[1]!.outcome).toBe('working');
  });

  it('keeps a finish only when it follows the start of the same attempt', () => {
    const [step] = RunStepTimeline.of({
      run: RUNNING,
      placements: [],
      markers: [started(1, at(0)), finished(1, at(1)), started(1, at(30))],
    }).steps();

    expect(step).toMatchObject({ startedAt: at(30), finishedAt: null, outcome: 'working' });
  });

  it('lists only the steps from 1 to the Run step budget', () => {
    const markers = Array.from({ length: 5 }, (_, i) => started(i + 1, at(i)));

    const steps = RunStepTimeline.of({
      run: { state: 'running', failureCode: null, limit: 3 },
      placements: [],
      markers,
    }).steps();

    expect(steps.map((step) => [step.index, step.outcome])).toEqual([
      [1, 'not_recorded'],
      [2, 'not_recorded'],
      [3, 'working'],
    ]);
  });

  it('is empty for a Run with no step', () => {
    expect(RunStepTimeline.of({ run: RUNNING, placements: [], markers: [] }).steps()).toEqual([]);
  });
});
