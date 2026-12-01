import { describe, expect, it } from 'vitest';
import { Run } from '../run.js';
import { AT, runData } from './run-fixtures.js';

const WORKER = '6f1c2a4e-9b7d-4c3a-8e21-0d5f6a7b8c9d';
const LATER = new Date(AT.getTime() + 60_000);
const WORKING_COPY = { runBranch: 'agent/x-r1', commits: [], hasUncommittedChanges: false };
const USAGE = {
  model: 'model-a',
  inputTokens: 10,
  outputTokens: 5,
  cacheReadTokens: 2,
  cacheWriteTokens: 0,
  costMicroUsd: 120,
  costSource: 'price_table' as const,
  pricesAsOf: '2026-12-01',
  sessionTotals: null,
};

const working = (patch: Parameters<typeof runData>[0] = {}) =>
  Run.restore(
    runData({
      state: 'running',
      claimedBy: WORKER,
      lastClaimedBy: WORKER,
      stepStartedAt: AT,
      waitingSince: null,
      ...patch,
    }),
  );

describe('the Token usage a Run records', () => {
  it('starts recording, with no step without figures', () => {
    expect(working().usageRecording).toEqual({ tracked: true, stepsWithoutFigures: 0 });
  });

  it('knows a Run restored as not recording', () => {
    expect(working({ usageTracked: false }).usageRecording.tracked).toBe(false);
  });

  it('hands the usage of a reported step to the store with the step', () => {
    const run = working();

    run.reportStep(
      WORKER,
      { kind: 'start', result: { outcome: 'done', summary: '' }, usage: USAGE },
      WORKING_COPY,
      [],
      LATER,
    );

    expect(run.pendingChanges().steps![0]).toMatchObject({ index: 1, usage: USAGE });
    expect(run.usageRecording.stepsWithoutFigures).toBe(0);
  });

  it.each([
    [
      'failed',
      { state: 'failed' as const, failure: { code: 'agent_failed' as const, detail: 'x' } },
    ],
    ['cancelled', { state: 'cancelled' as const }],
    ['timed_out', { state: 'timed_out' as const }],
  ])('counts a step that was running when the Run ended %s', (_name, report) => {
    const run = working({ cancelRequestedAt: AT });

    run.reportState(
      WORKER,
      { ...report, failure: report.state === 'failed' ? report.failure : null },
      LATER,
    );

    expect(run.usageRecording.stepsWithoutFigures).toBe(1);
    expect(run.pendingChanges().fields.stepsWithoutFigures).toBe(1);
  });

  it('does not count a Run that ends while no step runs, or one whose step reported', () => {
    const preparing = Run.restore(
      runData({ state: 'preparing', claimedBy: WORKER, lastClaimedBy: WORKER, waitingSince: null }),
    );
    preparing.reportState(
      WORKER,
      { state: 'failed', failure: { code: 'agent_failed', detail: 'x' } },
      LATER,
    );
    expect(preparing.usageRecording.stepsWithoutFigures).toBe(0);

    const delivering = working({ stepStartedAt: null });
    delivering.reportState(
      WORKER,
      { state: 'failed', failure: { code: 'delivery_failed', detail: 'x' } },
      LATER,
    );
    expect(delivering.usageRecording.stepsWithoutFigures).toBe(0);
  });

  it('counts a step refused for the limit, whose figures were lost', () => {
    const run = working({ stepCount: 10 });

    run.reportStep(
      WORKER,
      { kind: 'start', result: { outcome: 'done', summary: '' }, usage: USAGE },
      WORKING_COPY,
      [],
      LATER,
    );

    expect(run.lifecycle.state).toBe('failed');
    expect(run.usageRecording.stepsWithoutFigures).toBe(1);
    expect(run.pendingChanges().steps).toBeUndefined();
  });
});
