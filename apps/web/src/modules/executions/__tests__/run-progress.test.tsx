import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RunDetail } from '..';
import { RunProgressStrip } from '../features/run-detail/run-progress-strip';
import type { RunOutput } from '../../../platform/api';
import { fakeRunsApi } from './fake-runs-api';
import { aPart, aPhase, aWorkflowRun, figures } from './timeline-fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const nodes = () => {
  const strip = screen.getByRole('group', { name: 'Phases and Checkpoints in order' });
  return within(strip)
    .getAllByRole('listitem')
    .map((item) => ({
      text: item.textContent!.replace(/\s+/g, ' ').trim(),
      current: item.getAttribute('aria-current') === 'step',
    }));
};

const rounds = (...cost: number[]) =>
  cost.map((value, index) => ({
    round: index + 1,
    summary: `Round ${index + 1}.`,
    verdict: null,
    findings: [],
    usage: figures(value),
  }));

/** Build done, the review works now, then a Checkpoint and docs. */
const running = () =>
  aWorkflowRun([
    aPhase(0, { summary: 'Built.', rounds: rounds(0.2), parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
    aPhase(1, { state: 'running', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
    aPhase(2, { state: 'pending' }),
  ]);

describe('the progress strip', () => {
  it('shows the Phases and Checkpoints in the Workflow order, each with an icon and a word, the current one marked', () => {
    render(<RunProgressStrip run={running()} onChoose={vi.fn()} />);

    expect(nodes()).toEqual([
      { text: 'build work Done', current: false },
      { text: 'check review Running Current', current: true },
      { text: 'before-docs Checkpoint Not reached yet', current: false },
      { text: 'docs work Pending', current: false },
    ]);
    const strip = screen.getByRole('group', { name: 'Phases and Checkpoints in order' });
    expect(strip.querySelectorAll('svg[aria-hidden="true"]').length).toBeGreaterThanOrEqual(4);
  });

  it('notes the send-backs on the review that sent work back', () => {
    const run = aWorkflowRun(
      [
        aPhase(0, {
          summary: 'Fixed.',
          rounds: rounds(0.2, 0.1),
          parts: [
            aPart(0, [
              [1, 1, 1, 0.2],
              [2, 3, 1, 0.1],
            ]),
          ],
        }),
        aPhase(1, {
          state: 'running',
          rounds: [
            {
              round: 1,
              summary: 'Wrong.',
              verdict: 'changes_requested',
              findings: [{ text: 'Fix it.' }],
              usage: figures(0.1),
            },
          ],
          parts: [
            aPart(0, [
              [1, 2, 1, 0.1],
              [2, 4, 1, 0.1],
            ]),
          ],
        }),
      ],
      { sendBacks: { used: 1, limit: 2 } },
    );
    render(<RunProgressStrip run={run} onChoose={vi.fn()} />);

    expect(nodes()).toEqual([
      { text: 'build work Done', current: false },
      { text: 'check review Running Current Sent back 1 time', current: true },
    ]);
  });

  it('marks the Checkpoint a Run waits at as current, and the Phase after it as pending', () => {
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
    render(<RunProgressStrip run={run} onChoose={vi.fn()} />);

    expect(nodes()).toEqual([
      { text: 'build work Done', current: false },
      { text: 'check review Done', current: false },
      { text: 'before-docs Checkpoint Waiting for you Current', current: true },
      { text: 'docs work Pending', current: false },
    ]);
  });

  it('marks nothing as current in a finished Run, and says a Phase that did not finish so', () => {
    const run = aWorkflowRun(
      [
        aPhase(0, { parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
        aPhase(1, { state: 'failed', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
        aPhase(2, { state: 'pending' }),
      ],
      { state: 'failed' },
    );
    render(<RunProgressStrip run={run} onChoose={vi.fn()} />);

    expect(nodes()).toEqual([
      { text: 'build work Done', current: false },
      { text: 'check review Did not finish', current: false },
      { text: 'before-docs Checkpoint Not reached', current: false },
      { text: 'docs work Pending', current: false },
    ]);
  });

  it('marks the next Phase as current in words, though nothing happened there yet', () => {
    const run = aWorkflowRun(
      [
        aPhase(0, { parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
        aPhase(1, { state: 'pending' }),
        aPhase(2, { state: 'pending' }),
      ],
      { state: 'queued' },
    );
    render(<RunProgressStrip run={run} onChoose={vi.fn()} />);

    expect(nodes()).toEqual([
      { text: 'build work Done', current: false },
      { text: 'check review Pending Current', current: true },
      { text: 'before-docs Checkpoint Not reached yet', current: false },
      { text: 'docs work Pending', current: false },
    ]);
    const current = screen.getByText('Current').closest('li')!;
    expect(current.querySelector('[data-current]')!.className).toContain('border-2');
  });

  it('counts only the send-backs of the current part, so a Follow-up starts again', () => {
    const run = aWorkflowRun(
      [
        aPhase(0, {
          summary: 'Fixed.',
          rounds: rounds(0.2),
          parts: [
            aPart(0, [
              [1, 1, 1, 0.2],
              [2, 3, 1, 0.1],
            ]),
            aPart(1, [[1, 5, 1, 0.1]]),
          ],
        }),
        aPhase(1, {
          state: 'running',
          parts: [
            aPart(0, [
              [1, 2, 1, 0.1],
              [2, 4, 1, 0.1],
            ]),
            aPart(1, [[1, 6, 1, 0.1]]),
          ],
        }),
      ],
      { followUps: 1, sendBacks: { used: 1, limit: 2 } },
    );
    render(<RunProgressStrip run={run} onChoose={vi.fn()} />);

    expect(nodes()[1]!.text).not.toContain('Sent back');
  });

  it('scrolls inside its own area, which the keyboard reaches', () => {
    render(<RunProgressStrip run={running()} onChoose={vi.fn()} />);
    const area = screen.getByRole('group', { name: 'Phases and Checkpoints in order' });

    expect(area.className).toContain('overflow-x-auto');
    expect(area.getAttribute('tabindex')).toBe('0');
  });

  it('hands the latest entry of a Phase on when a node is chosen, and nothing for a pending one', async () => {
    const choose = vi.fn();
    render(<RunProgressStrip run={running()} onChoose={choose} />);

    await userEvent.click(screen.getByRole('button', { name: /check review Running/ }));
    expect(choose).toHaveBeenCalledWith('0/1/1');
    expect(screen.queryByRole('button', { name: /docs work Pending/ })).toBeNull();
  });
});

async function renderRun(run: RunOutput) {
  fakeRunsApi([run]);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RunDetail runId={run.id} />
    </QueryClientProvider>,
  );
  await screen.findByRole(
    'group',
    { name: 'Phases and Checkpoints in order' },
    { timeout: 10_000 },
  );
  return within(
    await screen.findByRole('region', { name: 'Timeline of ship' }, { timeout: 10_000 }),
  );
}

describe('choosing a node of the strip on the Run page', () => {
  it('moves focus to the latest entry of that Phase, opens it and scrolls it into view', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const run = aWorkflowRun(
      [
        aPhase(0, {
          summary: 'Fixed.',
          rounds: rounds(0.2, 0.1),
          parts: [
            aPart(0, [
              [1, 1, 1, 0.2],
              [2, 3, 1, 0.1],
            ]),
          ],
        }),
        aPhase(1, {
          verdict: 'approved',
          summary: 'Fine.',
          rounds: [
            {
              round: 1,
              summary: 'Wrong.',
              verdict: 'changes_requested',
              findings: [{ text: 'Fix it.' }],
              usage: figures(0.1),
            },
            { round: 2, summary: 'Fine.', verdict: 'approved', findings: [], usage: figures(0.1) },
          ],
          parts: [
            aPart(0, [
              [1, 2, 1, 0.1],
              [2, 4, 1, 0.1],
            ]),
          ],
        }),
      ],
      { state: 'succeeded', sendBacks: { used: 1, limit: 2 } },
    );
    const timeline = await renderRun(run);

    await userEvent.click(screen.getByRole('button', { name: /build work Done/ }));

    const items = timeline.getAllByTestId('run-timeline-entry');
    const build = within(items[2]!).getByRole('button');
    expect(document.activeElement).toBe(build);
    expect(build.getAttribute('aria-expanded')).toBe('true');
    expect(within(items[0]!).getByRole('button').getAttribute('aria-expanded')).toBe('false');
    expect(scrolled).toHaveBeenCalled();
  });

  it('moves focus to the Checkpoint a node stands for', async () => {
    const run = aWorkflowRun([
      aPhase(0, { parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
      aPhase(1, { verdict: 'approved', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
      aPhase(2, { state: 'running', parts: [aPart(0, [[1, 3, 1, 0.1]])] }),
    ]);
    const timeline = await renderRun(run);

    await userEvent.click(screen.getByRole('button', { name: /before-docs Checkpoint Passed/ }));

    expect(document.activeElement).toBe(timeline.getByTestId('run-checkpoint-item'));
  });
});
