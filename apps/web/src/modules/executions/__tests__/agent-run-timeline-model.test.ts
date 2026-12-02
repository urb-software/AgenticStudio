import { describe, expect, it } from 'vitest';
import { buildAgentTimeline } from '../features/run-detail/agent-run-timeline-model';
import type { RunMessageOutput, RunOutput } from '../../../platform/api';
import { aRun } from './fake-runs-api';
import { aRunStep } from './timeline-fixtures';

const T = (minute: number) => `2026-12-02T10:${String(minute).padStart(2, '0')}:00.000Z`;
const task: RunMessageOutput = { role: 'operator', kind: 'task', text: 'Add a store', at: T(0) };
const question = (text: string, minute: number): RunMessageOutput => ({
  role: 'agent',
  kind: 'question',
  text,
  at: T(minute),
});
const answer = (text: string, minute: number): RunMessageOutput => ({
  role: 'operator',
  kind: 'answer',
  text,
  at: T(minute),
});
const followUp = (text: string, minute: number, more: Partial<RunMessageOutput> = {}) =>
  ({ role: 'operator', kind: 'follow_up', text, at: T(minute), ...more }) as RunMessageOutput;
const partEnd = (part: RunMessageOutput['end'], minute: number): RunMessageOutput => ({
  role: 'studio',
  kind: 'part_end',
  text: '',
  end: part,
  at: T(minute),
});

const run = (patch: Partial<RunOutput>) => aRun({ state: 'succeeded', ...patch });
const keys = (items: ReturnType<typeof buildAgentTimeline>) => items.map((item) => item.key);

describe('buildAgentTimeline', () => {
  it('lists the Run steps oldest first, and nothing else for a Run with no marks', () => {
    const items = buildAgentTimeline(
      run({ runSteps: [aRunStep(2), aRunStep(1)], messages: [task] }),
    );

    expect(keys(items)).toEqual(['step-1', 'step-2']);
  });

  it('puts a Question after the step that asked it and its Answer before the next step', () => {
    const items = buildAgentTimeline(
      run({
        runSteps: [aRunStep(1, { outcome: 'question' }), aRunStep(2)],
        messages: [task, question('Which one?', 5), answer('The first.', 6)],
      }),
    );

    expect(keys(items)).toEqual(['step-1', 'question-1', 'answer-1', 'step-2']);
  });

  it('matches the k-th Question to the k-th step that asked, also when the oldest steps are gone', () => {
    const items = buildAgentTimeline(
      run({
        runSteps: [aRunStep(3, { outcome: 'question' }), aRunStep(4)],
        messages: [
          task,
          question('First?', 5),
          answer('One.', 6),
          question('Second?', 7),
          answer('Two.', 8),
        ],
      }),
    );

    expect(keys(items)).toEqual([
      'question-1',
      'answer-1',
      'step-3',
      'question-2',
      'answer-2',
      'step-4',
    ]);
  });

  it('puts a Follow-up before the first step of its part, and the end of the part before it', () => {
    const items = buildAgentTimeline(
      run({
        followUps: 1,
        runSteps: [aRunStep(1), aRunStep(2, { part: 1 })],
        messages: [
          task,
          partEnd({ state: 'succeeded', delivery: 'delivered' }, 20),
          followUp('Also HEAD.', 21),
        ],
      }),
    );

    expect(keys(items)).toEqual(['step-1', 'part-end-0', 'follow-up-1', 'step-2']);
  });

  it('keeps a Follow-up that has no step yet at the end', () => {
    const items = buildAgentTimeline(
      run({
        state: 'queued',
        followUps: 1,
        runSteps: [aRunStep(1)],
        messages: [task, followUp('Also HEAD.', 21)],
      }),
    );

    expect(keys(items)).toEqual(['step-1', 'follow-up-1']);
  });

  it('marks a Bring up to date and what a Follow-up came from and carried', () => {
    const items = buildAgentTimeline(
      run({
        followUps: 2,
        runSteps: [aRunStep(1), aRunStep(2, { part: 1 }), aRunStep(3, { part: 2 })],
        messages: [
          task,
          followUp('', 21, { source: 'bring_up_to_date', mergedCommit: 'a'.repeat(40) }),
          followUp('Fix them.', 22, {
            source: 'review_comments',
            sourceCount: 3,
            sourceAuthors: ['octocat', 'stranger'],
            findingsHanded: 1,
          }),
        ],
      }),
    );

    expect(items.filter((item) => item.kind === 'follow_up')).toMatchObject([
      { number: 1, bringUp: true, mergedCommit: 'a'.repeat(40), prepared: null },
      {
        number: 2,
        bringUp: false,
        prepared: 'Review comments (3 comments by octocat and stranger)',
        findingsHanded: 1,
      },
    ]);
  });

  it('marks a resume after the usage limit before the step that ran again', () => {
    const items = buildAgentTimeline(
      run({
        runSteps: [aRunStep(1, { outcome: 'question' }), aRunStep(2)],
        messages: [
          task,
          question('Which one?', 5),
          answer('The first.', 6),
          answer('Continue where you stopped.', 15),
        ],
      }),
    );

    expect(keys(items)).toEqual(['step-1', 'question-1', 'answer-1', 'resumed-1', 'step-2']);
    expect(items.find((item) => item.kind === 'resumed')).toMatchObject({ step: 2 });
  });

  it('gives a step with no row the part the Run is in, and a step with no part the part before', () => {
    const items = buildAgentTimeline(
      run({
        state: 'running',
        followUps: 1,
        runSteps: [
          aRunStep(1, { part: undefined, phase: 0 }),
          {
            index: 2,
            startedAt: null,
            finishedAt: null,
            durationMs: null,
            outcome: 'working',
            usage: null,
          },
        ],
        messages: [task, followUp('Again.', 21)],
      }),
    );

    expect(keys(items)).toEqual(['step-1', 'follow-up-1', 'step-2']);
  });

  it('shows marks without any step', () => {
    const items = buildAgentTimeline(
      run({ runSteps: undefined, messages: [task, question('Which one?', 5)] }),
    );

    expect(keys(items)).toEqual(['question-1']);
  });
});
