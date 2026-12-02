import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RunDetail } from '..';
import type { RunOutput } from '../../../platform/api';
import { aRun, fakeRunsApi } from './fake-runs-api';
import { aPart, aPhase, aWorkflowRun } from './timeline-fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

function renderRun(run: RunOutput) {
  fakeRunsApi([run]);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RunDetail runId={run.id} />
    </QueryClientProvider>,
  );
}

/** The title, once the lazy Details have loaded too. */
const heading = async () => {
  const title = await screen.findByRole('heading', { level: 1 });
  await screen.findByRole('heading', { level: 2, name: 'Details' }, { timeout: 10_000 });
  return title;
};
const details = () =>
  document.querySelector<HTMLDetailsElement>('[data-slot="run-details"] details')!;
const toggle = () => screen.getByText('Details', { selector: 'h2' });

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

/** Build and review done, the Run waits at the Checkpoint before docs. */
const atCheckpoint = () =>
  aWorkflowRun(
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

describe('the Details of the Run page', () => {
  it('are collapsed by default, and a click on the heading opens and closes them', async () => {
    renderRun(aRun({ state: 'running' }));
    await heading();

    expect(details().open).toBe(false);
    await userEvent.click(toggle());
    expect(details().open).toBe(true);
    await userEvent.click(toggle());
    expect(details().open).toBe(false);
  });

  it('remember the operator’s choice for the next Run page', async () => {
    const first = renderRun(aRun({ state: 'running' }));
    await heading();
    await userEvent.click(toggle());
    expect(details().open).toBe(true);
    first.unmount();

    renderRun(aRun({ state: 'running' }));
    await heading();
    expect(details().open).toBe(true);

    await userEvent.click(toggle());
    expect(window.localStorage.getItem('studio:run-details-open')).toBe('closed');
  });

  it('work without storage, collapsed', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    renderRun(aRun({ state: 'running' }));
    await heading();

    expect(details().open).toBe(false);
    await userEvent.click(toggle());
    expect(details().open).toBe(true);
  });

  it('name the agent, Provider and model of a Run with an agent', async () => {
    renderRun(aRun({ state: 'running', provider: 'codex' }));
    await heading();

    const facts = within(document.querySelector<HTMLElement>('[data-slot="run-details"]')!);
    expect(facts.getByText('Agent', { selector: 'dt' })).toBeTruthy();
    expect(facts.getByText('Provider', { selector: 'dt' })).toBeTruthy();
    expect(facts.getByText('Model', { selector: 'dt' })).toBeTruthy();
    expect(facts.queryByText('Workflow', { selector: 'dt' })).toBeNull();
  });

  it('name the Workflow and its commit, and no single agent, Provider or model, for a Workflow Run', async () => {
    renderRun(atCheckpoint());
    await heading();

    const facts = within(document.querySelector<HTMLElement>('[data-slot="run-details"]')!);
    expect(facts.getByText('Workflow', { selector: 'dt' })).toBeTruthy();
    expect(facts.getByText('At commit cccccccc')).toBeTruthy();
    for (const term of ['Agent', 'Agent commit', 'Provider', 'Model', 'Skills']) {
      expect(facts.queryByText(term, { selector: 'dt' }), term).toBeNull();
    }
  });

  it('keep the notes that used to be banners: why a Run waits, how it ended, how it was delivered', async () => {
    renderRun(aRun({ state: 'queued' }));
    await heading();
    expect(within(details()).getByText('Waiting to start.')).toBeTruthy();
  });

  it('hold how a cancelled Run ended and the delivery notes, not the page above the timeline', async () => {
    renderRun(
      aRun({
        state: 'cancelled',
        cancellation: { by: 'operator', reason: 'Stopped by the operator.' },
        runBranch: 'agent/x-r1',
      }),
    );
    await heading();

    expect(within(details()).getByText('Stopped by the operator.')).toBeTruthy();
    expect(within(details()).getByText('Nothing was pushed.')).toBeTruthy();
  });
});

describe('what needs the operator stays above the timeline, without opening anything', () => {
  const outside = (element: HTMLElement) => {
    expect(element.closest('details')).toBeNull();
  };

  it('a Question', async () => {
    renderRun(
      aRun({
        state: 'waiting_for_operator',
        question: { text: 'Which database?' },
        waiting: { reason: 'question' },
      }),
    );
    await heading();

    outside(screen.getByRole('button', { name: 'Send answer' }));
  });

  it('a Checkpoint waiting', async () => {
    renderRun(atCheckpoint());
    await heading();

    outside(await screen.findByRole('button', { name: 'Continue' }));
    outside(screen.getByRole('button', { name: 'Stop here' }));
  });

  it('a failure', async () => {
    renderRun(aRun({ state: 'failed', failure: { code: 'agent_failed', detail: 'It crashed.' } }));
    await heading();

    outside(screen.getByText('The agent stopped with an error.'));
    outside(screen.getByText('It crashed.'));
  });

  it('a resume', async () => {
    renderRun(
      aRun({
        state: 'failed',
        runBranch: 'agent/x-r1',
        failure: { code: 'usage_limit', detail: 'Resets at noon.' },
        resumable: true,
      }),
    );
    await heading();

    outside(screen.getByRole('button', { name: 'Resume run' }));
  });

  it('a failed delivery and its retry', async () => {
    renderRun(
      aRun({
        state: 'failed',
        runBranch: 'agent/x-r1',
        failure: { code: 'delivery_failed', detail: 'Push refused.' },
      }),
    );
    await heading();

    outside(screen.getByRole('button', { name: 'Retry delivery' }));
  });

  it('the pull request, bringing it up to date, closing it and the merge', async () => {
    const commit = 'b'.repeat(40);
    const run = aRun({
      state: 'succeeded',
      runBranch: 'agent/x-r1',
      delivery: 'delivered',
      pullRequest: {
        url: 'https://github.com/acme/shop/pull/7',
        number: 7,
        state: 'open',
        behindBy: 3,
        aheadBy: 1,
        mergeable: false,
        refreshedAt: '2026-11-16T12:00:00.000Z',
      },
      merge: { available: true },
      integrationBranch: 'dev',
      followUp: { allowed: true },
    });
    const api = fakeRunsApi([run]);
    api.setMergeReview(run.id, {
      state: 'ready',
      runCommit: commit,
      integrationCommit: 'a'.repeat(40),
      truncated: false,
      files: [{ path: 'src/app.ts', status: 'modified', cut: false }],
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RunDetail runId={run.id} />
      </QueryClientProvider>,
    );
    await heading();

    outside(screen.getByRole('region', { name: 'Pull request' }));
    outside(screen.getByRole('button', { name: 'Refresh' }));
    outside(screen.getByRole('button', { name: 'Bring up to date' }));
    outside(screen.getByRole('button', { name: 'Close without merging' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    outside(await screen.findByRole('button', { name: 'Approve and merge' }));
  });

  it('a merge that may have gone through unseen, and its record', async () => {
    renderRun(
      aRun({
        state: 'succeeded',
        runBranch: 'agent/x-r1',
        delivery: 'delivered',
        pullRequest: {
          url: 'https://github.com/acme/shop/pull/7',
          number: 7,
          state: 'merged',
          refreshedAt: '2026-11-16T12:00:00.000Z',
        },
        merge: { available: true },
        latestMergeApproval: {
          id: '00000000-0000-4000-8000-0000000000e1',
          approvedAt: '2026-11-21T12:00:00.000Z',
          approvedBy: 'operator',
          commit: 'b'.repeat(40),
          integrationBranch: 'dev',
          method: 'squash',
          checksSeen: [],
          result: 'not_carried_out',
          mergeOutcomeUnknown: true,
          refusal: { code: 'interrupted', reason: 'GitHub could not be reached.' },
        },
      }),
    );
    await heading();

    outside(screen.getByRole('button', { name: 'Record the merge' }));
  });

  it('the first-delivery reminder and the note about a pull request left open by a cancel', async () => {
    renderRun(
      aRun({
        state: 'succeeded',
        runBranch: 'agent/x-r1',
        delivery: 'delivered',
        pullRequest: { url: 'https://github.com/acme/shop/pull/7', number: 7 },
      }),
    );
    await heading();
    outside(await screen.findByText('First delivery to this repository.'));
  });

  it('a cancelled delivery that left a pull request open', async () => {
    renderRun(
      aRun({
        state: 'cancelled',
        runBranch: 'agent/x-r1',
        delivery: 'delivered',
        pullRequest: { url: 'https://github.com/acme/shop/pull/7', number: 7 },
      }),
    );
    await heading();

    outside(screen.getByText(/Cancelled during its delivery/));
  });

  it('all of them come before the timeline in the page', async () => {
    renderRun(atCheckpoint());
    await heading();

    const timeline = await screen.findByRole(
      'region',
      { name: 'Timeline of ship' },
      { timeout: 10_000 },
    );
    const before = (element: HTMLElement) =>
      Boolean(element.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(await screen.findByRole('button', { name: 'Continue' }))).toBe(true);
    expect(before(screen.getByRole('region', { name: 'Summary' }))).toBe(true);
  });

  it('keeps a Follow-up form and the notes that need no action out of the way of the top', async () => {
    renderRun(
      aRun({
        state: 'succeeded',
        runBranch: 'agent/x-r1',
        followUp: { allowed: true },
      }),
    );
    await heading();

    outside(screen.getByRole('button', { name: 'Send Follow-up' }));
  });
});
