import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RunDetail } from '..';
import { RunTimeline } from '../features/run-detail/run-timeline';
import type { RunOutput } from '../../../platform/api';
import { aRun, fakeRunsApi } from './fake-runs-api';
import { aPart, aPhase, aWorkflowRun, figures } from './timeline-fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

async function renderRun(run: RunOutput) {
  const api = fakeRunsApi([run]);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RunDetail runId={run.id} />
    </QueryClientProvider>,
  );
  return {
    api,
    timeline: within(
      await screen.findByRole('region', { name: 'Timeline of ship' }, { timeout: 10_000 }),
    ),
  };
}

type Timeline = Awaited<ReturnType<typeof renderRun>>['timeline'];
const entries = (timeline: Timeline) => timeline.getAllByTestId('run-timeline-entry');
const words = (timeline: Timeline) =>
  timeline
    .getByRole('list', { name: 'Timeline' })
    .querySelectorAll<HTMLElement>(
      ':scope > [data-testid="run-timeline-entry"], :scope > [data-testid="run-timeline-mark"], :scope > [data-testid="run-checkpoint-item"]',
    );

const FINDINGS = [
  { text: 'The loop never ends.', file: 'src/loop.ts', line: 12 },
  { text: '<img src=x onerror=alert(1)> and **not bold**.' },
];

/**
 * Build and review sent back once and approved, a Checkpoint passed, docs, then a Follow-up whose
 * build is done and whose review is under way: nine items in time order.
 */
function played(): RunOutput {
  return aWorkflowRun(
    [
      aPhase(0, {
        summary: 'Added the version.',
        stepsUsed: 3,
        usage: figures(0.8),
        rounds: [
          {
            round: 1,
            summary: 'Added the version.',
            verdict: null,
            findings: [],
            usage: figures(0.2),
          },
        ],
        parts: [
          aPart(0, [
            [1, 1, 1, 0.2],
            [2, 3, 1, 0.1],
          ]),
          aPart(1, [[1, 6, 1, 0.2]]),
        ],
      }),
      aPhase(1, {
        state: 'running',
        stepsUsed: 2,
        usage: figures(0.3),
        parts: [
          aPart(0, [
            [1, 2, 1, 0.1],
            [2, 4, 1, 0.1],
          ]),
        ],
      }),
      aPhase(2, {
        state: 'pending',
        stepsUsed: 1,
        parts: [aPart(0, [[1, 5, 1, 0.1]])],
      }),
    ],
    {
      followUps: 1,
      sendBacks: { used: 0, limit: 2 },
      messages: [
        {
          role: 'operator',
          kind: 'task',
          text: 'Add a health endpoint',
          at: '2026-12-02T10:00:00.000Z',
        },
        {
          role: 'operator',
          kind: 'follow_up',
          text: 'Also show the build version.',
          findingsHanded: 2,
          at: '2026-12-02T10:30:00.000Z',
        },
      ],
    },
  );
}

describe('Run page: the timeline of a Workflow Run', () => {
  it('lists the executions in the order they ran, with the marks of a send-back, a Checkpoint and a Follow-up between them', async () => {
    const { timeline } = await renderRun(played());

    const lines = [...words(timeline)].map(
      (item) => item.getAttribute('data-testid') + ': ' + item.textContent,
    );
    expect(lines.map((line) => line.replace(/\s+/g, ' '))).toEqual([
      expect.stringMatching(/^run-timeline-entry: Done build work Round 1/),
      expect.stringMatching(/^run-timeline-entry: Done check review Round 1/),
      expect.stringMatching(/^run-timeline-mark: Sent back 1 of 2/),
      expect.stringMatching(/^run-timeline-entry: Done build work Round 2/),
      expect.stringMatching(/^run-timeline-entry: Done check review Round 2/),
      expect.stringMatching(/^run-checkpoint-item: Checkpoint before-docs Passed/),
      expect.stringMatching(/^run-timeline-entry: Done docs work Round 1/),
      expect.stringMatching(/^run-timeline-mark: Follow-up 1 Also show the build version\./),
      expect.stringMatching(/^run-timeline-entry: Done build work Round 1/),
      expect.stringMatching(/^run-timeline-entry: Running check review Round 1/),
      expect.stringMatching(/^run-checkpoint-item: Checkpoint before-docs Not reached yet/),
      expect.stringMatching(/^run-timeline-entry: Pending docs work Round 1/),
    ]);
  });

  it('puts a send-back, with its number and the limit, after the review that asked for it', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: 'Fixed it.',
            usage: figures(0.3),
            rounds: [
              { round: 1, summary: 'Built.', verdict: null, findings: [], usage: figures(0.2) },
              { round: 2, summary: 'Fixed it.', verdict: null, findings: [], usage: figures(0.1) },
            ],
            parts: [
              aPart(0, [
                [1, 1, 1, 0.2],
                [2, 3, 1, 0.1],
              ]),
            ],
          }),
          aPhase(1, {
            verdict: 'approved',
            summary: 'Fine now.',
            usage: figures(0.2),
            rounds: [
              {
                round: 1,
                summary: 'Wrong.',
                verdict: 'changes_requested',
                findings: FINDINGS,
                usage: figures(0.1),
              },
              {
                round: 2,
                summary: 'Fine now.',
                verdict: 'approved',
                findings: [],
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
        { state: 'succeeded', sendBacks: { used: 1, limit: 2 } },
      ),
    );

    const order = [...words(timeline)].map((item) => item.textContent!.replace(/\s+/g, ' '));
    expect(order[0]).toMatch(/^Done build work Round 1/);
    expect(order[1]).toMatch(/^Done check review Round 1 Verdict: Changes requested/);
    expect(order[2]).toBe('Sent back 1 of 2');
    expect(order[3]).toMatch(/^Done build work Round 2/);
    expect(order[4]).toMatch(/^Done check review Round 2 Verdict: Approved/);
    expect(order).toHaveLength(5);
  });

  it('shows a collapsed entry as one line: state, Phase and kind, round, Verdict, agent, Run steps and cost, with no duration', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: 'Built.',
            stepsUsed: 2,
            usage: figures(0.25),
            rounds: [
              { round: 1, summary: 'Built.', verdict: null, findings: [], usage: figures(0.25) },
            ],
            parts: [aPart(0, [[1, 1, 2, 0.25]])],
          }),
          aPhase(1, {
            verdict: 'approved',
            summary: 'Fine.',
            rounds: [
              {
                round: 1,
                summary: 'Fine.',
                verdict: 'approved',
                findings: [],
                usage: figures(0.1),
              },
            ],
            parts: [aPart(0, [[1, 3, 1, 0.1]])],
          }),
        ],
        { state: 'succeeded' },
      ),
    );

    const [work, review] = entries(timeline);
    expect(work!.textContent).toContain('Done');
    expect(work!.textContent).toContain('build');
    expect(work!.textContent).toContain('work');
    expect(work!.textContent).toContain('Round 1');
    expect(work!.textContent).toContain('builder');
    expect(work!.textContent).toContain('2 run steps');
    expect(work!.textContent).toContain('est. $0.2500');
    expect(work!.textContent).not.toContain('Verdict');
    expect(review!.textContent).toContain('Verdict: Approved');
    expect(review!.textContent).toContain('1 run step');
    expect(timeline.getAllByRole('button', { expanded: false })).toHaveLength(2);
    expect(timeline.queryByTestId('run-entry-report')).toBeNull();
  });

  it('opens an entry with the keyboard: Provider and model, Token usage, the report, and the findings with their file', async () => {
    const run = aWorkflowRun(
      [
        aPhase(0, {
          summary: 'Built.',
          rounds: [
            { round: 1, summary: 'Built.', verdict: null, findings: [], usage: figures(0.2) },
          ],
          parts: [aPart(0, [[1, 1, 1, 0.2]])],
        }),
        aPhase(1, {
          verdict: 'approved',
          summary: 'Fine, with notes.',
          findings: FINDINGS,
          rounds: [
            {
              round: 1,
              summary: 'Fine, with notes.',
              verdict: 'approved',
              findings: FINDINGS,
              usage: figures(0.1),
            },
          ],
          parts: [aPart(0, [[1, 2, 1, 0.1]])],
        }),
      ],
      { state: 'succeeded' },
    );
    const { api, timeline } = await renderRun(run);
    api.setDiff(run.id, 'run', {
      baseCommit: 'a'.repeat(40),
      includesUnpushed: true,
      truncated: false,
      files: [{ path: 'src/loop.ts', status: 'modified', additions: 2, deletions: 1 }],
    });

    const button = timeline.getByRole('button', { name: /check review Round 1/ });
    button.focus();
    await userEvent.keyboard('{Enter}');

    expect(button.getAttribute('aria-expanded')).toBe('true');
    const [, review] = entries(timeline);
    expect(review!.textContent).toContain('Claude Code · model sonnet');
    expect(within(review!).getByTestId('run-entry-usage').textContent).toBe(
      '1,000 tokens · est. $0.1000',
    );
    expect(within(review!).getByTestId('run-entry-report').textContent).toBe('Fine, with notes.');
    expect(within(review!).getAllByTestId('run-finding')).toHaveLength(2);
    await userEvent.click(
      within(review!).getByRole('button', {
        name: /src\/loop\.ts\s*\(show it on the Changes tab\)/,
      }),
    );
    expect(
      (await screen.findByRole('tab', { name: 'Changes' })).getAttribute('aria-selected'),
    ).toBe('true');
    await userEvent.keyboard(' ');
  });

  it('closes an opened entry again, with Space', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun([aPhase(0, { summary: 'Built.', parts: [aPart(0, [[1, 1, 1, 0.2]])] })], {
        state: 'succeeded',
      }),
    );
    const button = timeline.getByRole('button', { name: /build work Round 1/ });
    button.focus();

    await userEvent.keyboard(' ');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard(' ');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(timeline.queryByTestId('run-entry-report')).toBeNull();
  });

  it('shortens a long report with a control to read all of it, and leaves a short one alone', async () => {
    const long = Array.from({ length: 12 }, (_, line) => `Line ${line + 1} of the report.`).join(
      '\n',
    );
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, { summary: long, parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
          aPhase(1, {
            summary: 'Short.',
            verdict: 'approved',
            parts: [aPart(0, [[1, 2, 1, 0.1]])],
          }),
        ],
        { state: 'succeeded' },
      ),
    );
    await userEvent.click(timeline.getByRole('button', { name: /build work Round 1/ }));
    await userEvent.click(timeline.getByRole('button', { name: /check review Round 1/ }));

    const [workReport, reviewReport] = timeline.getAllByTestId('run-entry-report');
    expect(workReport!.className).toContain('line-clamp-6');
    expect(reviewReport!.className).not.toContain('line-clamp-6');
    const readAll = timeline.getByRole('button', { name: 'Read all' });
    expect(readAll.getAttribute('aria-expanded')).toBe('false');
    expect(timeline.getAllByRole('button', { name: /Read all|Show less/ })).toHaveLength(1);
    await userEvent.click(readAll);

    expect(timeline.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    expect(workReport!.className).not.toContain('line-clamp-6');
    expect(workReport!.textContent).toBe(long);
  });

  it('shows a report and a finding with markup as text, never as markup', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: '<script>alert(1)</script> **bold** [a link](https://example.test)',
            parts: [aPart(0, [[1, 1, 1, 0.2]])],
          }),
          aPhase(1, {
            verdict: 'changes_requested',
            findings: FINDINGS,
            summary: '<img src=x onerror=alert(1)>',
            parts: [aPart(0, [[1, 2, 1, 0.1]])],
          }),
        ],
        { state: 'succeeded', reviewNotPassed: true, sendBacks: { used: 2, limit: 2 } },
      ),
    );
    await userEvent.click(timeline.getByRole('button', { name: /build work Round 1/ }));

    const reports = timeline
      .getAllByTestId('run-entry-report')
      .map((element) => element.textContent);
    expect(reports).toEqual([
      '<script>alert(1)</script> **bold** [a link](https://example.test)',
      '<img src=x onerror=alert(1)>',
    ]);
    const card = timeline.getByRole('list', { name: 'Timeline' });
    expect(card.querySelector('img, script, a, strong, b')).toBeNull();
    expect(
      timeline.getAllByTestId('run-finding-text').map((element) => element.textContent)[1],
    ).toBe('<img src=x onerror=alert(1)> and **not bold**.');
  });

  it('opens the last review by default when it did not pass, with its open findings', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: 'Tried again.',
            rounds: [
              { round: 1, summary: 'Built.', verdict: null, findings: [], usage: figures(0.2) },
              {
                round: 2,
                summary: 'Tried again.',
                verdict: null,
                findings: [],
                usage: figures(0.2),
              },
            ],
            parts: [
              aPart(0, [
                [1, 1, 1, 0.2],
                [2, 3, 1, 0.2],
              ]),
            ],
          }),
          aPhase(1, {
            verdict: 'changes_requested',
            findings: [{ text: 'Still open.' }],
            summary: 'Still wrong.',
            rounds: [
              {
                round: 1,
                summary: 'Wrong.',
                verdict: 'changes_requested',
                findings: FINDINGS,
                usage: figures(0.1),
              },
              {
                round: 2,
                summary: 'Still wrong.',
                verdict: 'changes_requested',
                findings: [{ text: 'Still open.' }],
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
        { state: 'succeeded', reviewNotPassed: true, sendBacks: { used: 1, limit: 1 } },
      ),
    );

    const items = entries(timeline);
    const [firstReview, lastReview] = [items[1]!, items[3]!];
    expect(within(firstReview).getByRole('button').getAttribute('aria-expanded')).toBe('false');
    expect(within(lastReview).getByRole('button').getAttribute('aria-expanded')).toBe('true');
    expect(within(lastReview).getByTestId('review-not-passed').textContent).toContain(
      'Review not passed',
    );
    expect(
      within(lastReview)
        .getAllByTestId('run-finding-text')
        .map((element) => element.textContent),
    ).toEqual(['Still open.']);
    expect(lastReview.textContent).toContain('Verdict: Changes requested');
    expect(timeline.getAllByTestId('review-not-passed')).toHaveLength(1);
    expect(timeline.getByTestId('run-send-backs').textContent).toBe('Send-backs used: 1 of 1');
  });

  it('marks a Checkpoint the Run waits at, before the Phase it precedes', async () => {
    const waiting = aWorkflowRun(
      [
        aPhase(0, { summary: 'Built.', parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
        aPhase(1, { verdict: 'approved', summary: 'Fine.', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
        aPhase(2, { state: 'pending' }),
      ],
      {
        state: 'waiting_for_operator',
        waiting: { reason: 'checkpoint', checkpoint: { id: 'before-docs', text: 'Read it.' } },
      },
    );
    const first = await renderRun(waiting);
    const mark = first.timeline.getByTestId('run-checkpoint-item');
    expect(mark.textContent).toContain('before-docs');
    expect(mark.textContent).toContain('Waiting for you');
    const order = [...words(first.timeline)].map((item) => item.getAttribute('data-testid'));
    expect(order.at(-2)).toBe('run-checkpoint-item');
    expect(order.at(-1)).toBe('run-timeline-entry');
  });

  it('shows the comment the operator wrote at a passed Checkpoint as plain text', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, { summary: 'Built.', parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
          aPhase(1, { verdict: 'approved', summary: 'Fine.', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
          aPhase(2, {
            state: 'running',
            checkpointComment: '<b>Keep the docs short.</b>',
            rounds: [
              { round: 1, summary: 'Started.', verdict: null, findings: [], usage: figures(0.1) },
            ],
            summary: 'Started.',
            parts: [aPart(0, [[1, 3, 1, 0.1]])],
          }),
        ],
        { followUps: 0 },
      ),
    );

    const mark = timeline.getByTestId('run-checkpoint-item');
    expect(mark.textContent).toContain('Passed');
    expect(timeline.getByTestId('run-checkpoint-comment').textContent).toBe(
      '<b>Keep the docs short.</b>',
    );
    expect(mark.querySelector('b')).toBeNull();
  });

  it('marks the entry that works now as current and announces it politely, and shows a pending one without figures', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, { summary: 'Built.', parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
          aPhase(1, { state: 'running' }),
          aPhase(2, { state: 'pending' }),
        ],
        {},
      ),
    );

    const [, running, pending] = entries(timeline);
    expect(running!.getAttribute('aria-current')).toBe('step');
    expect(running!.textContent).toContain('Running');
    expect(entries(timeline)[0]!.getAttribute('aria-current')).toBeNull();
    const live = timeline.getByTestId('run-timeline-live');
    expect(live.getAttribute('role')).toBe('status');
    expect(live.textContent).toBe('Working now: check, review, round 1');
    expect(pending!.textContent).toContain('Pending');
    expect(pending!.textContent).not.toContain('tokens');
    expect(pending!.textContent).not.toContain('No figures');
    expect(within(pending!).queryByRole('button')).toBeNull();
  });

  it('says a report is not kept for an earlier part, and keeps its figures', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: 'Again.',
            rounds: [
              { round: 1, summary: 'Again.', verdict: null, findings: [], usage: figures(0.3) },
            ],
            parts: [aPart(0, [[1, 1, 2, 0.5]]), aPart(1, [[1, 3, 1, 0.3]])],
          }),
        ],
        {
          state: 'succeeded',
          followUps: 1,
          sendBacks: null,
          messages: [
            { role: 'operator', kind: 'task', text: 'Do it', at: '2026-12-02T10:00:00.000Z' },
            {
              role: 'operator',
              kind: 'follow_up',
              text: 'And again.',
              at: '2026-12-02T10:30:00.000Z',
            },
          ],
        },
      ),
    );

    const [first, second] = entries(timeline);
    expect(first!.textContent).toContain('2 run steps');
    expect(first!.textContent).toContain('est. $0.5000');
    await userEvent.click(within(first!).getByRole('button'));
    expect(within(first!).getByTestId('run-entry-no-report').textContent).toBe('Report not kept.');
    await userEvent.click(within(second!).getByRole('button'));
    expect(within(second!).getByTestId('run-entry-report').textContent).toBe('Again.');
  });

  it('marks a Follow-up with its number and text, and that it carried the findings', async () => {
    const { timeline } = await renderRun(played());

    const mark = timeline.getByTestId('run-follow-up-text').closest('li')!;
    expect(mark.textContent).toContain('Follow-up 1');
    expect(mark.textContent).toContain('Also show the build version.');
    expect(mark.textContent).toContain('Carried the 2 open findings of the review.');
  });

  it('keeps the position order of a Run whose Run steps carry no part or round', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: 'Fixed.',
            rounds: [
              { round: 1, summary: 'Built.', verdict: null, findings: [], usage: null },
              { round: 2, summary: 'Fixed.', verdict: null, findings: [], usage: null },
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
                findings: [],
                usage: null,
              },
              { round: 2, summary: 'Fine.', verdict: 'approved', findings: [], usage: null },
            ],
          }),
        ],
        { state: 'succeeded', sendBacks: { used: 1, limit: 2 } },
      ),
    );

    const order = [...words(timeline)].map((item) => item.textContent!.replace(/\s+/g, ' '));
    expect(order.map((line) => line.slice(0, 22))).toEqual([
      'Done build work Round ',
      'Done check review Roun',
      'Sent back 1 of 2',
      'Done build work Round ',
      'Done check review Roun',
    ]);
    expect(order[0]).toContain('No figures');
    expect(order[0]).not.toContain('run step');
  });

  it('shows a Run started with an agent as it was: no timeline', async () => {
    const run = aRun({ state: 'running' });
    fakeRunsApi([run]);
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RunDetail runId={run.id} />
      </QueryClientProvider>,
    );

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('list', { name: 'Timeline' })).toBeNull();
    expect(screen.queryByTestId('run-timeline-entry')).toBeNull();
    expect(screen.queryByTestId('run-send-backs')).toBeNull();
  });

  it('has no accessibility violation, opened or not, in both themes', async () => {
    const { timeline } = await renderRun(played());
    await userEvent.click(timeline.getAllByRole('button', { name: /check review Round 1/ })[1]!);

    await expect(document.body).toHaveNoAxeViolations();
    document.documentElement.classList.add('dark');
    await expect(document.body).toHaveNoAxeViolations();
    document.documentElement.classList.remove('dark');
  });

  it('keeps long names and text inside the timeline at phone width', async () => {
    const { timeline } = await renderRun(played());

    const list = timeline.getByRole('list', { name: 'Timeline' });
    expect(list.className).toContain('overflow-hidden');
    for (const item of entries(timeline)) expect(item.querySelector('.break-all')).not.toBeNull();
  });
});

describe('Run page: the timeline while work goes back and the figures of a Run', () => {
  it('shows the next round of a sent-back Phase as running, and its review as pending, without figures', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            state: 'running',
            rounds: [
              { round: 1, summary: 'Built.', verdict: null, findings: [], usage: figures(0.2) },
            ],
            parts: [aPart(0, [[1, 1, 1, 0.2]])],
          }),
          aPhase(1, {
            state: 'pending',
            rounds: [
              {
                round: 1,
                summary: 'Wrong.',
                verdict: 'changes_requested',
                findings: FINDINGS,
                usage: figures(0.1),
              },
            ],
            parts: [aPart(0, [[1, 2, 1, 0.1]])],
          }),
        ],
        { sendBacks: { used: 1, limit: 2 } },
      ),
    );

    const order = [...words(timeline)].map((item) => item.textContent!.replace(/\s+/g, ' '));
    expect(order.map((line) => line.slice(0, 28))).toEqual([
      'Done build work Round 1 buil',
      'Done check review Round 1 Ve',
      'Sent back 1 of 2',
      'Running build work Round 2 b',
      'Pending check review Round 2',
    ]);
    expect(order[1]).toContain('Verdict: Changes requested');
    const [, , running, pending] = entries(timeline);
    expect(running!.getAttribute('aria-current')).toBe('step');
    expect(pending!.textContent).not.toContain('tokens');
  });

  it('says "Tokens not recorded" for a Run that never recorded usage, and shows the Workflow total', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun([aPhase(0, { state: 'running' })], { usage: null }),
    );

    expect(entries(timeline)[0]!.textContent).toContain('Tokens not recorded');
    expect(timeline.getByTestId('run-workflow-usage').textContent).toBe(
      'Workflow total: Tokens not recorded',
    );
  });

  it('shows the Workflow total, and says a lost step belongs to no Phase when only the total is incomplete', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: 'Built.',
            usage: figures(0.1),
            parts: [aPart(0, [[1, 1, 1, 0.1]])],
          }),
        ],
        {
          usage: figures(0.1, { complete: false, costComplete: false }),
        },
      ),
    );

    expect(timeline.getByTestId('run-workflow-usage').textContent).toContain('(incomplete)');
    expect(timeline.getByTestId('run-workflow-usage-note').textContent).toBe(
      'A step ended before it was recorded; it belongs to no Phase.',
    );
  });

  it('gives no such note when the Phase is itself incomplete', async () => {
    const incomplete = figures(0.1, { complete: false, costComplete: false });
    const { timeline } = await renderRun(
      aWorkflowRun([aPhase(0, { summary: 'Built.', usage: incomplete })], { usage: incomplete }),
    );

    expect(timeline.queryByTestId('run-workflow-usage-note')).toBeNull();
  });

  it('shows an incomplete cost as incomplete, never as exact', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, {
            summary: 'Built.',
            rounds: [
              {
                round: 1,
                summary: 'Built.',
                verdict: null,
                findings: [],
                usage: figures(0.3, { complete: false, costComplete: false }),
              },
            ],
            parts: [
              {
                part: 0,
                kind: 'first',
                usage: figures(0.3),
                rounds: [
                  {
                    round: 1,
                    firstStep: 1,
                    steps: 1,
                    usage: figures(0.3, { complete: false, costComplete: false }),
                  },
                ],
              },
            ],
          }),
        ],
        { state: 'succeeded' },
      ),
    );

    expect(within(entries(timeline)[0]!).getByTestId('run-entry-cost').textContent).toBe(
      'est. $0.3000 (incomplete)',
    );
  });
});

type Rounds = NonNullable<RunOutput['phases']>[number]['rounds'];
const round = (
  n: number,
  verdict: 'approved' | 'changes_requested' | null = null,
): Rounds[number] => ({
  round: n,
  summary: `Report ${n}.`,
  verdict,
  findings:
    verdict === 'changes_requested' ? [{ text: `Finding of round ${n}.`, file: 'src/a.ts' }] : [],
  usage: figures(n / 10),
});
const twoReviews = (phases: RunOutput['phases'], used: number) =>
  aWorkflowRun(phases!, {
    state: 'succeeded',
    sendBacks: { used, limit: 2 },
    workflow: {
      name: 'ship',
      commit: 'c'.repeat(40),
      items: [
        { id: 'build', kind: 'work', agent: 'builder' },
        { id: 'check', kind: 'review', agent: 'reviewer' },
        { id: 'audit', kind: 'review', agent: 'auditor' },
      ],
    },
  });
const reviewB = (patch: Parameters<typeof aPhase>[1]) =>
  aPhase(2, { kind: 'review', itemId: 'audit', ...patch });
const texts = (timeline: Timeline) =>
  [...words(timeline)].map((item) => item.textContent!.replace(/\s+/g, ' ').slice(0, 30));

describe('Run page: send-back marks with several review Phases', () => {
  it('marks a send-back only after the review that sent work back, not after one that approved', async () => {
    const { timeline } = await renderRun(
      twoReviews(
        [
          aPhase(0, {
            summary: 'Report 2.',
            rounds: [round(1), round(2)],
            parts: [
              aPart(0, [
                [1, 1, 1, 0.1],
                [2, 4, 1, 0.2],
              ]),
            ],
          }),
          aPhase(1, {
            verdict: 'approved',
            summary: 'Report 2.',
            rounds: [round(1, 'approved'), round(2, 'approved')],
            parts: [
              aPart(0, [
                [1, 2, 1, 0.1],
                [2, 5, 1, 0.2],
              ]),
            ],
          }),
          reviewB({
            verdict: 'approved',
            summary: 'Report 2.',
            rounds: [round(1, 'changes_requested'), round(2, 'approved')],
            parts: [
              aPart(0, [
                [1, 3, 1, 0.1],
                [2, 6, 1, 0.2],
              ]),
            ],
          }),
        ],
        1,
      ),
    );

    expect(texts(timeline)).toEqual([
      'Done build work Round 1 builde',
      'Done check review Round 1 Verd',
      'Done audit review Round 1 Verd',
      'Sent back 1 of 2',
      'Done build work Round 2 builde',
      'Done check review Round 2 Verd',
      'Done audit review Round 2 Verd',
    ]);
  });

  it('numbers the marks in their order when both reviews sent work back', async () => {
    const { timeline } = await renderRun(
      twoReviews(
        [
          aPhase(0, {
            summary: 'Report 3.',
            rounds: [round(1), round(2), round(3)],
            parts: [
              aPart(0, [
                [1, 1, 1, 0.1],
                [2, 3, 1, 0.2],
                [3, 6, 1, 0.3],
              ]),
            ],
          }),
          aPhase(1, {
            verdict: 'approved',
            summary: 'Report 3.',
            rounds: [round(1, 'changes_requested'), round(2, 'approved'), round(3, 'approved')],
            parts: [
              aPart(0, [
                [1, 2, 1, 0.1],
                [2, 4, 1, 0.2],
                [3, 7, 1, 0.3],
              ]),
            ],
          }),
          reviewB({
            verdict: 'approved',
            summary: 'Report 2.',
            rounds: [round(1, 'changes_requested'), round(2, 'approved')],
            parts: [
              aPart(0, [
                [1, 5, 1, 0.1],
                [2, 8, 1, 0.2],
              ]),
            ],
          }),
        ],
        2,
      ),
    );

    const marks = texts(timeline).filter((line) => line.startsWith('Sent back'));
    expect(marks).toEqual(['Sent back 1 of 2', 'Sent back 2 of 2']);
    const order = texts(timeline);
    expect(order[order.indexOf('Sent back 1 of 2') - 1]).toContain('check review Round 1');
    expect(order[order.indexOf('Sent back 2 of 2') - 1]).toContain('audit review Round 1');
  });

  it('restarts the numbering in the part of a Follow-up', async () => {
    const run = twoReviews(
      [
        aPhase(0, {
          summary: 'Report 2.',
          rounds: [round(1), round(2)],
          parts: [
            aPart(0, [
              [1, 1, 1, 0.1],
              [2, 3, 1, 0.2],
            ]),
            aPart(1, [
              [1, 5, 1, 0.1],
              [2, 7, 1, 0.2],
            ]),
          ],
        }),
        aPhase(1, {
          verdict: 'approved',
          summary: 'Report 2.',
          rounds: [round(1, 'changes_requested'), round(2, 'approved')],
          parts: [
            aPart(0, [
              [1, 2, 1, 0.1],
              [2, 4, 1, 0.2],
            ]),
            aPart(1, [
              [1, 6, 1, 0.1],
              [2, 8, 1, 0.2],
            ]),
          ],
        }),
      ],
      1,
    );
    run.followUps = 1;
    run.messages = [
      { role: 'operator', kind: 'task', text: 'Do it', at: '2026-12-02T10:00:00.000Z' },
      { role: 'operator', kind: 'follow_up', text: 'Again.', at: '2026-12-02T10:30:00.000Z' },
    ];
    const { timeline } = await renderRun(run);

    expect(texts(timeline).filter((line) => line.startsWith('Sent back'))).toEqual([
      'Sent back 1 of 2',
      'Sent back 1 of 2',
    ]);
  });
});

describe('Run page: timeline details', () => {
  it('marks a Checkpoint that was passed, with the comment, in the timeline', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, { summary: 'Built.', parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
          aPhase(1, { verdict: 'approved', summary: 'Fine.', parts: [aPart(0, [[1, 2, 1, 0.1]])] }),
          aPhase(2, {
            state: 'running',
            checkpointComment: 'Keep it short.',
            rounds: [round(1)],
            summary: 'Report 1.',
            parts: [aPart(0, [[1, 3, 1, 0.1]])],
          }),
        ],
        {},
      ),
    );

    expect(timeline.getByTestId('run-checkpoint-item').textContent).toContain('Passed');
    expect(timeline.getByTestId('run-checkpoint-comment').textContent).toBe('Keep it short.');
  });

  it('announces the entry that works now again when the Run moves on', async () => {
    const client = new QueryClient();
    const first = aWorkflowRun(
      [aPhase(0, { state: 'running' }), aPhase(1, { state: 'pending' })],
      {},
    );
    const later = aWorkflowRun(
      [
        aPhase(0, { summary: 'Built.', parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
        aPhase(1, { state: 'running' }),
      ],
      {},
    );
    const ui = (run: RunOutput) => (
      <QueryClientProvider client={client}>
        <RunTimeline run={run} />
      </QueryClientProvider>
    );
    const { rerender } = render(ui(first));
    expect(screen.getByTestId('run-timeline-live').textContent).toBe(
      'Working now: build, work, round 1',
    );

    rerender(ui(later));

    expect(screen.getByTestId('run-timeline-live').textContent).toBe(
      'Working now: check, review, round 1',
    );
  });

  it('says "Review not passed" in words on the collapsed line of the last review', async () => {
    const { timeline } = await renderRun(
      aWorkflowRun(
        [
          aPhase(0, { summary: 'Built.', parts: [aPart(0, [[1, 1, 1, 0.2]])] }),
          aPhase(1, {
            verdict: 'changes_requested',
            findings: [{ text: 'Open.' }],
            summary: 'No.',
            parts: [aPart(0, [[1, 2, 1, 0.1]])],
          }),
        ],
        { state: 'succeeded', reviewNotPassed: true, sendBacks: { used: 2, limit: 2 } },
      ),
    );
    const button = timeline.getAllByRole('button')[1]!;
    await userEvent.click(button);

    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.textContent).toContain('Review not passed');
  });

  it('shows what each round of a sent-back Phase used and reported, and an earlier review with its findings', async () => {
    const { timeline } = await renderRun(
      twoReviews(
        [
          aPhase(0, {
            summary: 'Report 2.',
            rounds: [round(1), round(2)],
            parts: [
              aPart(0, [
                [1, 1, 1, 0.1],
                [2, 3, 1, 0.2],
              ]),
            ],
          }),
          aPhase(1, {
            verdict: 'approved',
            summary: 'Report 2.',
            rounds: [round(1, 'changes_requested'), round(2, 'approved')],
            parts: [
              aPart(0, [
                [1, 2, 1, 0.1],
                [2, 4, 1, 0.2],
              ]),
            ],
          }),
        ],
        1,
      ),
    );
    const [work1, review1, work2] = entries(timeline);

    expect(within(work1!).getByTestId('run-entry-cost').textContent).toBe('est. $0.1000');
    expect(within(work2!).getByTestId('run-entry-cost').textContent).toBe('est. $0.2000');
    await userEvent.click(within(work2!).getByRole('button'));
    expect(within(work2!).getByTestId('run-entry-usage').textContent).toBe(
      '2,000 tokens · est. $0.2000',
    );
    expect(within(work2!).getByTestId('run-entry-report').textContent).toBe('Report 2.');
    await userEvent.click(within(review1!).getByRole('button'));
    expect(within(review1!).getByTestId('run-finding-text').textContent).toBe(
      'Finding of round 1.',
    );
    expect(within(review1!).getByRole('button', { name: /src\/a\.ts/ })).toBeTruthy();
  });

  it('shows one entry per Phase in position order for a Run that kept no usage, with the Follow-up after the last', async () => {
    const run = aWorkflowRun(
      [
        aPhase(0, { summary: 'Built.', rounds: [{ ...round(1), usage: null }] }),
        aPhase(1, { state: 'running' }),
      ],
      {
        usage: null,
        followUps: 1,
        messages: [
          { role: 'operator', kind: 'task', text: 'Do it', at: '2026-12-02T10:00:00.000Z' },
          { role: 'operator', kind: 'follow_up', text: 'Again.', at: '2026-12-02T10:30:00.000Z' },
        ],
      },
    );
    const { timeline } = await renderRun(run);

    const lines = texts(timeline);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Done build work Round 1/);
    expect(lines[1]).toMatch(/^Running check review Round 1/);
    expect(lines[2]).toMatch(/^Follow-up 1 Again\./);
  });
});
