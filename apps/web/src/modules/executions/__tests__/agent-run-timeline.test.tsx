import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunDetail } from '..';
import type { RunMessageOutput, RunOutput, RunStepOutput } from '../../../platform/api';
import { anEvent, aRun, fakeRunsApi } from './fake-runs-api';
import { aRunStep, figures } from './timeline-fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

async function renderRun(run: RunOutput, setup?: (api: ReturnType<typeof fakeRunsApi>) => void) {
  const api = fakeRunsApi([run]);
  setup?.(api);
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RunDetail runId={run.id} />
    </QueryClientProvider>,
  );
  const timeline = await screen.findByRole('list', { name: 'Timeline' }, { timeout: 10_000 });
  return { api, view, timeline: within(timeline), list: timeline };
}

const T = (minute: number) => `2026-12-02T10:${String(minute).padStart(2, '0')}:00.000Z`;
const TASK: RunMessageOutput = { role: 'operator', kind: 'task', text: 'Add a store', at: T(0) };
const result = (index: number, summary: string): RunStepOutput => ({
  index,
  kind: index === 1 ? 'start' : 'resume',
  outcome: 'done',
  summary,
  checks: [],
  reportedAt: T(index),
});
const keys = (list: HTMLElement) =>
  [...list.children].map((item) => item.getAttribute('data-timeline-key'));

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.classList.remove('dark');
});

describe('Run page: the timeline of a Run started with an agent', () => {
  it('has an entry per Run step with its number, duration, outcome in words and cost', async () => {
    const run = aRun({
      state: 'succeeded',
      usage: figures(0.4),
      runSteps: [
        aRunStep(1, { outcome: 'question', usage: figures(0.1) }, 3),
        aRunStep(2, { usage: figures(0.3) }, 5),
      ],
      messages: [
        TASK,
        { role: 'agent', kind: 'question', text: 'Which one?', at: T(2) },
        { role: 'operator', kind: 'answer', text: 'The first.', at: T(3) },
      ],
    });
    const { timeline } = await renderRun(run);

    const entries = timeline.getAllByTestId('run-timeline-entry');
    expect(entries).toHaveLength(2);
    expect(entries[0]!.textContent).toContain('Run step 1');
    expect(within(entries[0]!).getByTestId('run-step-outcome').textContent).toBe(
      'Asked a Question',
    );
    expect(within(entries[0]!).getByTestId('run-entry-duration').textContent).toBe('3m 0s');
    expect(within(entries[0]!).getByTestId('run-entry-cost').textContent).toContain('$0.10');
    expect(within(entries[1]!).getByTestId('run-step-outcome').textContent).toBe('Done');
    expect(within(entries[1]!).getByTestId('run-entry-duration').textContent).toBe('5m 0s');
    expect(within(entries[1]!).getByTestId('run-entry-cost').textContent).toContain('$0.30');
  });

  it('shows the report at the Run step that ended with it, and the log inside the entry', async () => {
    const run = aRun({
      state: 'succeeded',
      usage: figures(0.4),
      runSteps: [aRunStep(1), aRunStep(2)],
      messages: [TASK],
    });
    const { timeline } = await renderRun(run, (api) => {
      api.setSteps(run.id, [result(1, 'Added the store.'), result(2, 'Wrote the tests.')]);
      api.storeEvents(
        run.id,
        anEvent(1, { stepIndex: 1, kind: 'step_started', text: 'Run step 1 started' }),
        anEvent(2, { stepIndex: 1, text: 'creating the store' }),
        anEvent(3, { stepIndex: 1, kind: 'step_finished', text: 'Run step 1 finished: done' }),
        anEvent(4, { stepIndex: 2, kind: 'step_started', text: 'Run step 2 started' }),
        anEvent(5, { stepIndex: 2, text: 'writing the tests' }),
      );
    });

    // The newest step is open; the report is the one it ended with, and its log is in the entry.
    const open = timeline.getAllByTestId('run-timeline-entry')[1]!;
    expect((await within(open).findByTestId('run-entry-report')).textContent).toBe(
      'Wrote the tests.',
    );
    expect(await within(open).findByRole('log', { name: 'Log of Run step 2' })).toBeTruthy();
    await waitFor(() => expect(open.textContent).toContain('writing the tests'));
    expect(open.textContent).not.toContain('creating the store');
    // The first step opens on a click and shows its own report and log.
    const first = timeline.getAllByTestId('run-timeline-entry')[0]!;
    await userEvent.click(within(first).getByRole('button', { name: /Run step 1/ }));
    expect((await within(first).findByTestId('run-entry-report')).textContent).toBe(
      'Added the store.',
    );
    await waitFor(() => expect(first.textContent).toContain('creating the store'));
  });

  it('follows a working step: its log is live, it is the current entry and a live region names it', async () => {
    const run = aRun({
      state: 'running',
      usage: figures(0.1),
      runSteps: [
        aRunStep(1),
        {
          index: 2,
          startedAt: T(20),
          finishedAt: null,
          durationMs: null,
          outcome: 'working',
          usage: null,
        },
      ],
      messages: [TASK],
    });
    const { api, timeline } = await renderRun(run);
    await waitFor(() => expect(api.streams()).toHaveLength(1));

    const entries = timeline.getAllByTestId('run-timeline-entry');
    expect(entries[1]!.getAttribute('aria-current')).toBe('step');
    expect(within(entries[1]!).getByTestId('run-step-outcome').textContent).toBe('Working');
    expect(screen.getByTestId('run-timeline-live').textContent).toBe('Working now: Run step 2');
    act(() =>
      api
        .streams()[0]!
        .push(
          anEvent(7, { stepIndex: 2, text: 'thinking out loud' }),
          anEvent(8, { stepIndex: 1, text: 'another step' }),
        ),
    );
    await waitFor(() => expect(entries[1]!.textContent).toContain('thinking out loud'));
    expect(entries[1]!.textContent).not.toContain('another step');
    expect(api.streams()).toHaveLength(1);
  });

  it('marks a resume after the usage limit before the step that went on', async () => {
    const run = aRun({
      state: 'succeeded',
      usage: figures(0.2),
      runSteps: [aRunStep(1), aRunStep(2)],
      messages: [
        TASK,
        { role: 'operator', kind: 'answer', text: 'Continue where you stopped.', at: T(15) },
      ],
    });
    const { list, timeline } = await renderRun(run);

    expect(keys(list)).toEqual(['step-1', 'resumed-1', 'step-2']);
    const mark = timeline.getByText('Resumed after the usage limit').closest('li')!;
    expect(mark.textContent).toContain('Run step 2 went on where it stopped.');
    expect(mark.textContent).toContain('Continue where you stopped.');
  });

  it('shows a Run step cut by the usage limit with its outcome in words, and the resume form outside the timeline', async () => {
    const run = aRun({
      state: 'failed',
      failure: { code: 'usage_limit', detail: 'The usage limit was reached.' },
      resumable: true,
      usage: figures(0.2),
      runSteps: [aRunStep(1), aRunStep(2, { outcome: 'usage_limit' })],
      messages: [TASK],
    });
    const { timeline } = await renderRun(run);

    const entries = timeline.getAllByTestId('run-timeline-entry');
    expect(within(entries[1]!).getByTestId('run-step-outcome').textContent).toBe('Usage limit');
    const resume = await screen.findByRole('region', { name: 'Resume after the usage limit' });
    expect(resume.closest('[aria-label="Timeline"]')).toBeNull();
  });

  it('shows a failed Run step in words, with the failure above the timeline', async () => {
    const run = aRun({
      state: 'failed',
      failure: { code: 'agent_failed', detail: 'It broke.' },
      usage: figures(0.2),
      runSteps: [aRunStep(1), aRunStep(2, { outcome: 'failed' })],
      messages: [TASK],
    });
    const { timeline } = await renderRun(run);

    const entries = timeline.getAllByTestId('run-timeline-entry');
    expect(within(entries[1]!).getByTestId('run-step-outcome').textContent).toBe('Failed');
    expect(entries[1]!.getAttribute('data-outcome')).toBe('failed');
    expect(screen.getByText('It broke.')).toBeTruthy();
  });

  it('says what it cannot: no figures for a step that reported none, tokens not recorded for an old Run', async () => {
    const silent = aRun({
      state: 'succeeded',
      usage: figures(0.1),
      runSteps: [
        aRunStep(1, {
          usage: { ...figures(0), inputTokens: 0, estimatedCostUsd: null, complete: false },
        }),
      ],
      messages: [TASK],
    });
    const first = await renderRun(silent);
    expect(first.timeline.getByTestId('run-entry-cost').textContent).toBe(
      'No figures reported (incomplete)',
    );
    first.view.unmount();

    const old = aRun({
      state: 'succeeded',
      usage: null,
      runSteps: [aRunStep(1, { usage: null })],
      messages: [TASK],
    });
    const second = await renderRun(old);
    expect(second.timeline.getByTestId('run-entry-cost').textContent).toBe('Tokens not recorded');
  });

  it('opens and closes an entry from the keyboard', async () => {
    const run = aRun({
      state: 'succeeded',
      usage: figures(0.2),
      runSteps: [aRunStep(1), aRunStep(2)],
      messages: [TASK],
    });
    const { timeline } = await renderRun(run);
    const button = timeline.getByRole('button', { name: /Run step 1/ });
    expect(button.getAttribute('aria-expanded')).toBe('false');

    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard(' ');
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('has a summary bar and no progress strip, and keeps the Task', async () => {
    const run = aRun({
      state: 'succeeded',
      task: 'Add a store',
      usage: figures(0.2),
      steps: { used: 2, usedInPart: 2 },
      runSteps: [aRunStep(1), aRunStep(2)],
      messages: [TASK],
    });
    await renderRun(run);

    expect(screen.getByRole('region', { name: 'Summary' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Progress' })).toBeNull();
    expect(screen.queryByText('Send-backs')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Task' })).toBeTruthy();
    expect(screen.getByText('Add a store', { selector: 'p' })).toBeTruthy();
  });

  it('has no accessibility violations in the light and the dark theme', async () => {
    const run = aRun({
      state: 'waiting_for_operator',
      question: { text: 'Which one?', options: ['A', 'B'], recommendation: 'A' },
      usage: figures(0.2),
      followUps: 1,
      runSteps: [aRunStep(1), aRunStep(2, { part: 1, outcome: 'question' })],
      messages: [
        TASK,
        {
          role: 'studio',
          kind: 'part_end',
          text: '',
          end: { state: 'succeeded', delivery: 'delivered' },
          at: T(10),
        },
        { role: 'operator', kind: 'follow_up', text: 'Again.', at: T(11) },
        {
          role: 'agent',
          kind: 'question',
          text: 'Which one?',
          options: ['A', 'B'],
          recommendation: 'A',
          at: T(12),
        },
      ],
    });
    const { view } = await renderRun(run);

    await expect(view.container).toHaveNoAxeViolations();
    document.documentElement.classList.add('dark');
    await expect(view.container).toHaveNoAxeViolations();
  });

  it('keeps the time of everything the old conversation card timed', async () => {
    const run = aRun({
      state: 'waiting_for_operator',
      task: 'Add a store',
      createdAt: T(0),
      question: { text: 'Which one?' },
      usage: figures(0.2),
      followUps: 1,
      runSteps: [aRunStep(1), aRunStep(2, { part: 1, outcome: 'question' })],
      messages: [
        TASK,
        {
          role: 'studio',
          kind: 'part_end',
          text: '',
          end: { state: 'succeeded', delivery: 'delivered' },
          at: T(10),
        },
        { role: 'operator', kind: 'follow_up', text: 'Again.', at: T(11) },
        { role: 'agent', kind: 'question', text: 'Which one?', at: T(12) },
        { role: 'operator', kind: 'answer', text: 'This.', at: T(13) },
        { role: 'operator', kind: 'answer', text: 'Continue where you stopped.', at: T(14) },
      ],
    });
    const { timeline } = await renderRun(run, (api) =>
      api.setSteps(run.id, [result(1, 'Done it.')]),
    );

    const marks = timeline.getAllByTestId('run-timeline-mark');
    expect(marks.map((mark) => mark.querySelector('time')?.getAttribute('datetime'))).toEqual([
      T(10),
      T(11),
      T(12),
      T(13),
      T(14),
    ]);
    // The first step's result and the Task keep the times the card showed.
    await userEvent.click(timeline.getByRole('button', { name: /Run step 1/ }));
    const entry = timeline.getAllByTestId('run-timeline-entry')[0]!;
    await within(entry).findByTestId('run-entry-report');
    expect(entry.querySelector('time')?.getAttribute('datetime')).toBe(T(1));
    const task = screen.getByRole('heading', { name: 'Task' }).closest('[data-slot="card"]')!;
    expect(task.querySelector('time')?.getAttribute('datetime')).toBe(T(0));
  });

  it('shows a Follow-up, a resume message and the note of a part end as text, never as markup', async () => {
    const markup = '<img src=x onerror=alert(1)> **bold** <script>alert(1)</script>';
    const run = aRun({
      state: 'running',
      followUps: 1,
      usage: figures(0.2),
      runSteps: [aRunStep(1), aRunStep(2, { part: 1 })],
      messages: [
        TASK,
        {
          role: 'studio',
          kind: 'part_end',
          text: markup,
          end: { state: 'failed', failureCode: 'agent_failed' },
          at: T(10),
        },
        { role: 'operator', kind: 'follow_up', text: markup, at: T(11) },
        { role: 'operator', kind: 'answer', text: markup, at: T(12) },
      ],
    });
    const { timeline, view } = await renderRun(run);

    const marks = timeline.getAllByTestId('run-timeline-mark');
    expect(marks[0]!.textContent).toContain(markup);
    expect(timeline.getByTestId('run-follow-up-text').textContent).toBe(markup);
    expect(marks[2]!.textContent).toContain(markup);
    for (const tag of ['img', 'script', 'b']) {
      expect(view.container.querySelector(tag)).toBeNull();
    }
  });
});
