import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RunSummaryBar } from '../features/run-detail/run-summary-bar';
import type { RunOutput, RunStepSummaryOutput, RunUsageOutput } from '../../../platform/api';
import { aRun } from './fake-runs-api';
import { aPart, aPhase, aWorkflowRun, figures } from './timeline-fixtures';

const step = (index: number, patch: Partial<RunStepSummaryOutput> = {}): RunStepSummaryOutput => ({
  index,
  startedAt: '2026-12-01T10:00:00.000Z',
  finishedAt: '2026-12-01T10:01:00.000Z',
  durationMs: 60_000,
  outcome: 'done',
  usage: null,
  ...patch,
});

function show(run: RunOutput) {
  render(<RunSummaryBar run={run} />);
  const bar = screen.getByRole('region', { name: 'Summary' });
  const fact = (term: string) => {
    const dt = within(bar).getByText(term, { selector: 'dt' });
    return dt.parentElement!.querySelector('dd')!.textContent;
  };
  return { bar, fact };
}

const workflowRun = (more: Partial<RunOutput> = {}) =>
  aWorkflowRun(
    [
      aPhase(0, { parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
      aPhase(1, { state: 'running', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
    ],
    {
      runSteps: [
        step(1, { phase: 0, part: 0, round: 1 }),
        step(2, { phase: 1, part: 0, round: 1 }),
      ],
      steps: { used: 2, usedInPart: 2 },
      stepBudget: 12,
      ...more,
    },
  );

describe('the summary bar', () => {
  it('says where a Workflow Run is, its working time, Run steps, figures and send-backs', () => {
    const { fact } = show(workflowRun({ sendBacks: { used: 1, limit: 2 } }));

    expect(fact('Where')).toBe('check');
    expect(fact('Working time')).toBe('2m 0s');
    expect(fact('Run steps')).toBe('2 of 12');
    expect(fact('Tokens')).toBe('10,000 tokens');
    expect(fact('Estimated cost')).toBe('est. $1.00');
    expect(fact('Send-backs')).toBe('1 of 2');
  });

  it('names the Follow-up the Run is in', () => {
    const { fact } = show(workflowRun({ followUps: 2 }));

    expect(fact('Where')).toBe('check · Follow-up 2');
  });

  it('says a Run waiting at a Checkpoint waits there', () => {
    const run = aWorkflowRun(
      [
        aPhase(0, { parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
        aPhase(1, { verdict: 'approved', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
        aPhase(2, { state: 'pending' }),
      ],
      {
        state: 'waiting_for_operator',
        waiting: { reason: 'checkpoint', checkpoint: { id: 'before-docs', text: 'Read it.' } },
      },
    );
    const { fact } = show(run);

    expect(fact('Where')).toBe('Checkpoint before-docs, waiting for you');
  });

  it.each([
    ['succeeded', 'Succeeded'],
    ['failed', 'Failed'],
    ['cancelled', 'Cancelled'],
    ['timed_out', 'Timed out'],
  ] as const)('says a %s Run ended in words', (state, word) => {
    const { fact } = show(workflowRun({ state, followUps: 1 }));

    expect(fact('Where')).toBe(`${word} · Follow-up 1`);
  });

  it('says a Run whose review did not pass ended so', () => {
    const { fact } = show(workflowRun({ state: 'succeeded', reviewNotPassed: true }));

    expect(fact('Where')).toBe('Succeeded · review not passed');
  });

  it('says where a queued or cancel-requested Run is in words', () => {
    expect(show(aRun({ state: 'queued' })).fact('Where')).toBe('Queued');
  });

  it('shows the state of an agent Run, and no send-backs', () => {
    const { bar, fact } = show(aRun({ state: 'running', steps: { used: 3, usedInPart: 3 } }));

    expect(fact('Where')).toBe('Running');
    expect(within(bar).queryByText('Send-backs')).toBeNull();
  });

  describe('working time', () => {
    it('is not recorded when the answer carries no Run steps, and none yet before the first', () => {
      expect(show(aRun({ runSteps: undefined })).fact('Working time')).toBe('not recorded');
    });

    it('is none yet for a Run without a Run step', () => {
      expect(show(aRun({ runSteps: [] })).fact('Working time')).toBe('none yet');
    });

    it('is at least the known time when a Run step has no times', () => {
      const run = workflowRun({
        runSteps: [
          step(1, { phase: 0, part: 0, round: 1 }),
          step(2, { startedAt: null, finishedAt: null, durationMs: null }),
        ],
      });

      expect(show(run).fact('Working time')).toBe('at least 1m 0s');
    });

    it('is not recorded when no Run step has a time', () => {
      const run = aRun({
        runSteps: [step(1, { startedAt: null, finishedAt: null, durationMs: null })],
      });

      expect(show(run).fact('Working time')).toBe('not recorded');
    });

    it('counts the running Run step to now', () => {
      const started = new Date(Date.now() - 30_000).toISOString();
      const run = aRun({
        state: 'running',
        runSteps: [
          step(1),
          step(2, { startedAt: started, finishedAt: null, durationMs: null, outcome: 'working' }),
        ],
      });

      expect(show(run).fact('Working time')).toMatch(/^1m (2[89]|3\d)s so far$/);
    });

    it('says in words that it is not the time since the start', () => {
      const { bar } = show(workflowRun());

      const term = within(bar).getByText('Working time', { selector: 'dt' });
      expect(term.textContent).toContain('Run steps only, not the time since the start');
    });
  });

  describe('Run steps', () => {
    it('counts the Run steps since the start against the budget of the part in a Follow-up', () => {
      const run = workflowRun({ followUps: 1, steps: { used: 7, usedInPart: 2 }, stepBudget: 17 });

      expect(show(run).fact('Run steps')).toBe('7 of 17');
    });

    it('shows the count alone when the answer carries no budget', () => {
      const run = aRun({ steps: { used: 4, usedInPart: 4 } });

      expect(show(run).fact('Run steps')).toBe('4');
    });
  });

  describe('the figures say what they cannot say', () => {
    const usage = (patch: Partial<RunUsageOutput>) => figures(0.1, patch);

    it('says "not recorded" for a Run that kept no usage', () => {
      const { fact } = show(aRun({ usage: null }));

      expect(fact('Tokens')).toBe('not recorded');
      expect(fact('Estimated cost')).toBe('not recorded');
    });

    it('says "none yet" before a Run step reported', () => {
      const none = usage({ inputTokens: 0, estimatedCostUsd: null });
      const { fact } = show(aRun({ usage: none }));

      expect(fact('Tokens')).toBe('none yet');
      expect(fact('Estimated cost')).toBe('none yet');
    });

    it('marks a total that misses a Run step as incomplete', () => {
      const { fact } = show(
        aRun({ usage: usage({ complete: false, costComplete: false, inputTokens: 5_000 }) }),
      );

      expect(fact('Tokens')).toBe('5,000 tokens (incomplete)');
      expect(fact('Estimated cost')).toBe('est. $0.1000 (incomplete)');
    });

    it('says "no price" when no Run step has a price', () => {
      const { fact } = show(aRun({ usage: usage({ estimatedCostUsd: null }) }));

      expect(fact('Tokens')).toBe('1,000 tokens');
      expect(fact('Estimated cost')).toBe('no price');
    });

    it('says a Run step that reported nothing is incomplete, never zero', () => {
      const none = usage({
        inputTokens: 0,
        estimatedCostUsd: null,
        complete: false,
        costComplete: false,
      });
      const { fact } = show(aRun({ usage: none }));

      expect(fact('Tokens')).toBe('no figures reported (incomplete)');
      expect(fact('Estimated cost')).toBe('cost incomplete');
    });
  });

  it('shows the send-backs of a Workflow with no send-back allowed as 0 of 0', () => {
    expect(show(workflowRun({ sendBacks: { used: 0, limit: 0 } })).fact('Send-backs')).toBe(
      '0 of 0',
    );
  });
});
