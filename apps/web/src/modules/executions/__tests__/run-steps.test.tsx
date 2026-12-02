import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunDetail } from '..';
import type { RunOutput, RunStepSummaryOutput } from '../../../platform/api';
import { anEvent, fakeRunsApi } from './fake-runs-api';
import { aPart, aPhase, aWorkflowRun, figures } from './timeline-fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

// jsdom lays nothing out, so the viewer's height is stubbed (400px: 20 rows in view).
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date('2026-12-01T10:17:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const at = (clock: string) => `2026-12-01T${clock}.000Z`;
const step = (index: number, patch: Partial<RunStepSummaryOutput> = {}): RunStepSummaryOutput => ({
  index,
  startedAt: null,
  finishedAt: null,
  durationMs: null,
  outcome: 'done',
  usage: null,
  ...patch,
});

/**
 * Build asked a Question in step 1 (1m 30s), waited 12m for the answer, then finished in step 2
 * (2m 42s); the review is working on step 3. Step 4 ended before it was stored.
 */
function played(more: Partial<RunOutput> = {}): RunOutput {
  return aWorkflowRun(
    [
      aPhase(0, {
        summary: 'Added the version.',
        stepsUsed: 2,
        usage: figures(0.3),
        rounds: [{ round: 1, summary: 'Added.', verdict: null, findings: [], usage: figures(0.3) }],
        parts: [aPart(0, [[1, 1, 2, 0.3]])],
      }),
      aPhase(1, {
        state: 'running',
        stepsUsed: 1,
        usage: figures(0.1),
        parts: [aPart(0, [[1, 3, 1, 0.1]])],
      }),
    ],
    {
      runSteps: [
        step(1, {
          phase: 0,
          part: 0,
          round: 1,
          startedAt: at('10:00:00'),
          finishedAt: at('10:01:30'),
          outcome: 'question',
        }),
        step(2, {
          phase: 0,
          part: 0,
          round: 1,
          startedAt: at('10:13:30'),
          finishedAt: at('10:16:12'),
        }),
        step(3, { phase: 1, part: 0, round: 1, startedAt: at('10:16:20'), outcome: 'working' }),
        step(4, { startedAt: at('10:16:40'), outcome: 'not_recorded' }),
      ],
      ...more,
    },
  );
}

function renderRun(run: RunOutput) {
  const api = fakeRunsApi([run]);
  const { container } = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RunDetail runId={run.id} />
    </QueryClientProvider>,
  );
  return Object.assign(api, { container });
}

const timeline = async () =>
  within(await screen.findByRole('region', { name: 'Timeline of ship' }, { timeout: 10_000 }));
const entryOf = async (n: number) =>
  within((await timeline()).getAllByTestId('run-timeline-entry')[n]!);
const openEntry = async (n: number) => {
  const entry = await entryOf(n);
  await userEvent.click(entry.getByRole('heading', { level: 3 }).querySelector('button')!);
  return entry;
};
const rowsOf = (entry: ReturnType<typeof within>): HTMLElement[] =>
  entry.getAllByTestId('run-step');
const shownIn = (element: HTMLElement) =>
  [...element.querySelectorAll('[data-slot="log-text"]')].map((text) => text.textContent);

describe('Run steps in a timeline entry', () => {
  it('shows the entry’s duration (the sum of its steps) and the wait for an answer apart', async () => {
    renderRun(played());

    const build = await entryOf(0);
    expect(build.getByTestId('run-entry-duration').textContent).toBe('4m 12s');
    expect(build.getByTestId('run-entry-waited').textContent).toBe('waited 12m 0s for an answer');
    // Working: the time so far, from the step's start.
    const review = await entryOf(1);
    expect(review.getByTestId('run-entry-duration').textContent).toBe('40s so far');
    expect(review.queryByTestId('run-entry-waited')).toBeNull();
  });

  it('says an entry’s total is at least what is known when a step has no time', async () => {
    const run = played({
      runSteps: [
        step(1, {
          phase: 0,
          part: 0,
          round: 1,
          startedAt: at('10:00:00'),
          finishedAt: at('10:01:30'),
        }),
        step(2, { phase: 0, part: 0, round: 1 }),
      ],
    });
    renderRun(run);

    const build = await openEntry(0);

    expect(build.getByTestId('run-entry-duration').textContent).toBe('at least 1m 30s');
  });

  it('shows the attempts of a step added up, not the last attempt alone', async () => {
    const run = played({
      runSteps: [
        step(1, {
          phase: 0,
          part: 0,
          round: 1,
          startedAt: at('10:30:00'),
          finishedAt: at('10:33:00'),
          durationMs: 4 * 60_000,
        }),
      ],
    });
    renderRun(run);

    const build = await openEntry(0);

    expect(rowsOf(build)[0]!.textContent).toMatch(/Run step 1[\s\S]*4m 0s/);
    expect(build.getByTestId('run-entry-duration').textContent).toBe('4m 0s');
  });

  it('adds the running attempt to the attempts that ended while a step works', async () => {
    const run = played({
      runSteps: [
        step(3, {
          phase: 1,
          part: 0,
          round: 1,
          startedAt: at('10:16:20'),
          durationMs: 120_000,
          outcome: 'working',
        }),
      ],
    });
    renderRun(run);

    const review = await openEntry(1);

    expect(rowsOf(review)[0]!.textContent).toMatch(/Run step 3[\s\S]*2m 40s so far/);
  });

  it('says a step of a Run that waits for a worker is waiting for one', async () => {
    const run = played({
      state: 'queued',
      runSteps: [
        step(3, { phase: 1, part: 0, round: 1, startedAt: at('10:16:20'), outcome: 'waiting' }),
      ],
    });
    renderRun(run);

    const review = await openEntry(1);

    expect(rowsOf(review)[0]!.textContent).toMatch(/Run step 3[\s\S]*Waiting for a worker/);
  });

  it('lists the steps of an opened entry in order with number, duration and outcome in words', async () => {
    renderRun(played());

    const build = await openEntry(0);

    const rows = rowsOf(build);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Run step 1[\s\S]*1m 30s[\s\S]*Asked a Question/),
      expect.stringMatching(/^Run step 2[\s\S]*2m 42s[\s\S]*Done/),
    ]);
    // The wait follows the step that asked, and is not part of any step's duration.
    expect(within(rows[0]!).getByText('Waited 12m 0s for an answer')).toBeTruthy();
    const review = await openEntry(1);
    expect(rowsOf(review)[0]!.textContent).toMatch(/Run step 3[\s\S]*40s so far[\s\S]*Working/);
  });

  it('leaves a step that ended before it was stored out of every entry', async () => {
    renderRun(played());

    await openEntry(0);
    await openEntry(1);

    const all = (await timeline()).getAllByTestId('run-step').map((row) => row.textContent);
    expect(all.some((text) => text?.startsWith('Run step 4'))).toBe(false);
  });

  it('says not recorded where a time is missing (a Run from before the markers were kept)', async () => {
    const run = played({
      runSteps: [
        step(1, { phase: 0, part: 0, round: 1 }),
        step(2, { phase: 0, part: 0, round: 1 }),
      ],
    });
    renderRun(run);

    const build = await openEntry(0);

    expect(build.getByTestId('run-entry-duration').textContent).toBe('not recorded');
    expect(rowsOf(build)[0]!.textContent).toMatch(/Run step 1[\s\S]*not recorded[\s\S]*Done/);
  });

  it('shows no steps for an answer that has none', async () => {
    const run = played();
    delete run.runSteps;
    renderRun(run);

    const build = await openEntry(0);

    expect(build.queryAllByTestId('run-step')).toEqual([]);
    expect(build.queryByTestId('run-entry-duration')).toBeNull();
  });
});

describe('the log of a Run step in its entry', () => {
  it('reads a finished step’s entries once, with step=, and shows only its lines, redacted', async () => {
    const run = played();
    const api = renderRun(run);
    api.storeEvents(
      run.id,
      anEvent(1, { kind: 'step_started', text: 'Run step 1 started' }),
      anEvent(2, { text: 'in step one' }),
      anEvent(3, { kind: 'step_started', stepIndex: 2, text: 'Run step 2 started' }),
      anEvent(4, { stepIndex: 2, text: 'TOKEN=••••••[redacted]', redacted: true }),
    );
    const build = await openEntry(0);

    await userEvent.click(within(rowsOf(build)[1]!).getByRole('button', { name: /Run step 2/ }));

    const stepLog = await build.findByRole('log', { name: 'Log of Run step 2' });
    await waitFor(() =>
      expect(shownIn(stepLog)).toEqual(['Run step 2 started', 'TOKEN=••••••[redacted]']),
    );
    expect(stepLog.querySelector('[data-tone="warn"] [data-slot="log-text"]')?.textContent).toBe(
      'TOKEN=••••••[redacted]',
    );
    const asked = () =>
      api.calls('events').filter((call) => call.query?.get('step') === '2').length;
    expect(asked()).toBe(1);
    // Closing and opening it again reads nothing more.
    const toggle = within(rowsOf(build)[1]!).getByRole('button', { name: /Run step 2/ });
    await userEvent.click(toggle);
    expect(build.queryByRole('log', { name: 'Log of Run step 2' })).toBeNull();
    await userEvent.click(toggle);
    await build.findByRole('log', { name: 'Log of Run step 2' });
    expect(asked()).toBe(1);
  });

  it('has no accessibility violations with a step’s log open in an entry', async () => {
    const run = played();
    const api = renderRun(run);
    api.storeEvents(run.id, anEvent(1, { text: 'in step one' }));
    const build = await openEntry(0);
    await userEvent.click(within(rowsOf(build)[0]!).getByRole('button', { name: /Run step 1/ }));
    await build.findByRole('log', { name: 'Log of Run step 1' });
    await waitFor(() => expect(build.queryByText('Loading the log…')).toBeNull());

    await expect(api.container).toHaveNoAxeViolations();
  });

  it('follows a working step live from the page’s one stream, with no second connection', async () => {
    const run = played();
    const api = renderRun(run);
    await waitFor(() => expect(api.streams()).toHaveLength(1));
    const review = await openEntry(1);

    await userEvent.click(within(rowsOf(review)[0]!).getByRole('button', { name: /Run step 3/ }));
    const stepLog = await review.findByRole('log', { name: 'Log of Run step 3' });
    act(() =>
      api
        .streams()[0]!
        .push(
          anEvent(7, { stepIndex: 3, text: 'reading the diff' }),
          anEvent(8, { stepIndex: 1, text: 'another step' }),
        ),
    );
    await waitFor(() => expect(shownIn(stepLog)).toEqual(['reading the diff']));
    act(() => api.streams()[0]!.push(anEvent(9, { stepIndex: 3, text: 'found one issue' })));

    await waitFor(() => expect(shownIn(stepLog)).toEqual(['reading the diff', 'found one issue']));
    expect(api.streams()).toHaveLength(1);
    expect(api.calls('events').some((call) => call.query?.get('step') !== null)).toBe(false);
  });
});

describe('the Log tab grouped by Run step', () => {
  const headings = async () =>
    [
      ...(await screen.findByRole('log', { name: 'Run log' })).querySelectorAll(
        '[data-tone="section"]',
      ),
    ].map((row) => row.querySelector('[data-slot="log-text"]')?.textContent);

  it('has a section per Run step with its Phase, round, duration and outcome in the heading', async () => {
    const run = played();
    const api = fakeRunsApi([run]);
    api.storeEvents(
      run.id,
      anEvent(1, { kind: 'step_started', text: 'Run step 1 started' }),
      anEvent(2, { text: 'one' }),
      anEvent(3, { kind: 'step_started', stepIndex: 2, text: 'Run step 2 started' }),
      anEvent(4, { stepIndex: 2, text: 'two' }),
      anEvent(5, { kind: 'step_started', stepIndex: 3, text: 'Run step 3 started' }),
      anEvent(6, { stepIndex: 3, text: 'three' }),
      anEvent(7, { kind: 'step_started', stepIndex: 4, text: 'Run step 4 started' }),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RunDetail runId={run.id} />
      </QueryClientProvider>,
    );

    await waitFor(async () =>
      expect(await headings()).toEqual([
        'Run step 1 · build · round 1 · 1m 30s · Asked a Question',
        'Run step 2 · build · round 1 · 2m 42s · Done',
        'Run step 3 · check · round 1 · working · Working',
        'Run step 4 · not recorded · Not recorded',
      ]),
    );
  });

  it('opens only the newest section while the Run works, and all of them once it has ended', async () => {
    const run = played();
    const api = fakeRunsApi([run]);
    api.storeEvents(
      run.id,
      anEvent(1, { kind: 'step_started', text: 'Run step 1 started' }),
      anEvent(2, { text: 'one' }),
      anEvent(3, { kind: 'step_started', stepIndex: 3, text: 'Run step 3 started' }),
      anEvent(4, { stepIndex: 3, text: 'three' }),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RunDetail runId={run.id} />
      </QueryClientProvider>,
    );

    const viewer = await screen.findByRole('log', { name: 'Run log' });
    await waitFor(() => expect(shownIn(viewer)).toContain('three'));
    expect(shownIn(viewer)).not.toContain('one');
    const [older] = within(viewer).getAllByRole('button', { name: /Run step 1/ });
    expect(older!.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(older!);
    await waitFor(() => expect(shownIn(viewer)).toContain('one'));
  });

  it('opens every section for a Run that has ended', async () => {
    const run = played({ state: 'succeeded' });
    const api = fakeRunsApi([run]);
    api.storeEvents(
      run.id,
      anEvent(1, { kind: 'step_started', text: 'Run step 1 started' }),
      anEvent(2, { text: 'one' }),
      anEvent(3, { kind: 'step_started', stepIndex: 3, text: 'Run step 3 started' }),
      anEvent(4, { stepIndex: 3, text: 'three' }),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RunDetail runId={run.id} />
      </QueryClientProvider>,
    );

    const viewer = await screen.findByRole('log', { name: 'Run log' });

    await waitFor(() => expect(shownIn(viewer)).toContain('three'));
    expect(shownIn(viewer)).toContain('one');
  });
});
