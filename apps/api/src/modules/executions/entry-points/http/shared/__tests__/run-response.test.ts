import { describe, expect, it } from 'vitest';
import {
  NO_WORKER_FOR_REFRESH,
  runResponseSchema,
  toRunListItem,
  toRunResponse,
} from '../run-response.js';

const NO_PULL_REQUEST_STATUS: Parameters<typeof toRunResponse>[0]['pullRequestStatus'] = {
  state: null,
  behindBy: null,
  aheadBy: null,
  mergeable: null,
  refreshedAt: null,
  refreshError: null,
  retryAt: null,
  refresh: 'idle',
  checks: null,
  checksOnOtherCommit: false,
  preparation: null,
  prepareError: null,
  closedFromStudioAt: null,
  runBranchDeletedAt: null,
  runBranchDeletionFailure: null,
};

const T0 = new Date('2026-11-15T12:00:00.000Z');
const T1 = new Date('2026-11-15T12:05:00.000Z');
const T2 = new Date('2026-11-15T12:10:00.000Z');
const QUESTION = {
  text: 'Which database?',
  options: ['PostgreSQL', 'SQLite'],
  recommendation: 'PostgreSQL',
};

const run = {
  id: '0b8e5c2d-1f3a-4d6e-9a7b-2c4d6e8f0a1b',
  projectId: '3a5c7e9b-2d4f-4a6c-8e0b-1d3f5a7c9e2b',
  provider: 'codex' as const,
  agent: {
    name: 'default-codex',
    source: 'built_in' as const,
    commit: null as string | null,
    provider: 'codex' as const,
    model: 'default',
    instructions: '',
    skills: [] as string[],
  },
  workflow: null,
  mcpServers: [] as { name: string; reachable: boolean | null; hasToken: boolean }[],
  sendBack: null as { used: number; limit: number } | null,
  reviewNotPassed: false,
  phases: [
    {
      position: 0,
      itemId: null,
      kind: 'work' as const,
      state: 'running' as const,
      verdict: null,
      findings: [] as { text: string; file?: string; line?: number }[],
      summary: null,
      checkpointComment: null as string | null,
      rounds: [] as {
        round: number;
        summary: string | null;
        verdict: 'approved' | 'changes_requested' | null;
        findings: { text: string; file?: string; line?: number }[];
      }[],
      agent: {
        name: 'default-codex',
        source: 'built_in' as const,
        commit: null as string | null,
        provider: 'codex' as const,
        model: 'default',
        instructions: 'Never shown.',
        skills: [] as string[],
      },
      stepsUsed: 1,
    },
  ],
  task: 'Add a store',
  state: 'waiting_for_operator' as const,
  startCommit: 'a'.repeat(40),
  createdAt: T0,
  startedAt: T0,
  finishedAt: null,
  failure: null,
  workingCopy: null,
  limits: { stepMinutes: 60, maxSteps: 10, waitingDays: 14, maxTotalSteps: 50 },
  stepCount: 1,
  stepsInPart: 1,
  followUpCount: 0,
  commitsPushed: null as readonly boolean[] | null,
  cancelRequestedAt: null,
  cancellation: null,
  delivery: null,
  pullRequest: null,
  pullRequestStatus: NO_PULL_REQUEST_STATUS,
  deliveryRequested: false,
  failingChecks: [],
  environmentFileSupplied: false,
  resumable: false,
  question: QUESTION as { text: string; options?: string[]; recommendation?: string } | null,
  waiting: { reason: 'question' } as Parameters<typeof toRunResponse>[0]['waiting'],
  usage: null as Parameters<typeof toRunResponse>[0]['usage'],
  phaseUsage: [{ usage: null, parts: [], currentRounds: [] }] as Parameters<
    typeof toRunResponse
  >[0]['phaseUsage'],
  messages: [{ kind: 'question' as const, question: QUESTION, at: T1 }] as Parameters<
    typeof toRunResponse
  >[0]['messages'],
};

describe('Run response: why the Run waits', () => {
  it('says a Run with an open Question waits for an answer to it', () => {
    const response = runResponseSchema.parse(toRunResponse(run));

    expect(response.waiting).toEqual({ reason: 'question' });
  });

  it('says a Run at a Checkpoint waits at it, with its id and text, and no Question', () => {
    const response = runResponseSchema.parse(
      toRunResponse({
        ...run,
        question: null,
        messages: [],
        waiting: { reason: 'checkpoint', checkpoint: { id: 'look', text: 'Read the plan.' } },
      }),
    );

    expect(response.waiting).toEqual({
      reason: 'checkpoint',
      checkpoint: { id: 'look', text: 'Read the plan.' },
    });
    expect(response.question).toBeUndefined();
  });

  it('says nothing of a wait for a Run that does not wait', () => {
    const response = runResponseSchema.parse(
      toRunResponse({ ...run, state: 'running', question: null, waiting: null }),
    );

    expect(response).not.toHaveProperty('waiting');
  });

  it('keeps the reason, and the Checkpoint, in a list item, which has no conversation', () => {
    const item = toRunListItem({
      ...run,
      question: null,
      waiting: { reason: 'checkpoint', checkpoint: { id: 'look', text: 'Read the plan.' } },
    });

    expect(item.waiting).toEqual({
      reason: 'checkpoint',
      checkpoint: { id: 'look', text: 'Read the plan.' },
    });
  });
});

describe('Run response: conversation', () => {
  it('shows the open question of a waiting Run, with its options and recommendation', () => {
    const response = runResponseSchema.parse(toRunResponse(run));

    expect(response.question).toEqual(QUESTION);
    expect(response.messages).toEqual([
      { role: 'operator', kind: 'task', text: 'Add a store', at: T0.toISOString() },
      {
        role: 'agent',
        kind: 'question',
        text: 'Which database?',
        options: ['PostgreSQL', 'SQLite'],
        recommendation: 'PostgreSQL',
        at: T1.toISOString(),
      },
    ]);
  });

  it('lists the answer after its question, and no open question once answered', () => {
    const response = toRunResponse({
      ...run,
      state: 'queued',
      question: null,
      messages: [...run.messages, { kind: 'answer', text: 'PostgreSQL', at: T2 }],
    });

    expect(response.question).toBeUndefined();
    expect(response.messages?.map(({ role, kind, text }) => [role, kind, text])).toEqual([
      ['operator', 'task', 'Add a store'],
      ['agent', 'question', 'Which database?'],
      ['operator', 'answer', 'PostgreSQL'],
    ]);
  });

  it('leaves the conversation and the open question out of list items (coordinator decision)', () => {
    const item = toRunListItem(run);

    expect(item).not.toHaveProperty('messages');
    expect(item).not.toHaveProperty('question');
    expect(item).toMatchObject({ id: run.id, state: 'waiting_for_operator' });
  });

  it('shows the model of the Run on a list item too, without the instructions', () => {
    const named = {
      ...run,
      agent: { ...run.agent, model: 'gpt-6.2-sol', instructions: 'Review.' },
    };

    expect(toRunResponse(named).agent).toMatchObject({
      model: 'gpt-6.2-sol',
      instructions: 'Review.',
      skills: [],
    });
    const { agent } = toRunListItem(named);
    expect(agent.model).toBe('gpt-6.2-sol');
    expect(agent).not.toHaveProperty('instructions');
  });

  it('names the skills the agent had when the Run started, on the answer and on a list item', () => {
    const withSkills = {
      ...run,
      agent: { ...run.agent, source: 'definitions' as const, skills: ['notes', 'lint'] },
    };

    expect(toRunResponse(withSkills).agent.skills).toEqual(['notes', 'lint']);
    expect(toRunListItem(withSkills).agent.skills).toEqual(['notes', 'lint']);
    expect(toRunResponse(run).agent.skills).toEqual([]);
  });

  it('shows the Task alone before any question', () => {
    expect(
      toRunResponse({ ...run, state: 'running', question: null, messages: [] }).messages,
    ).toEqual([{ role: 'operator', kind: 'task', text: 'Add a store', at: T0.toISOString() }]);
  });
});

describe('Run response: Phases', () => {
  it('lists the Phases of a single Run with the agent, skills and Run steps of each, no instructions', () => {
    const named = {
      ...run,
      phases: [
        {
          ...run.phases[0]!,
          agent: { ...run.phases[0]!.agent, skills: ['notes', 'lint'] },
          stepsUsed: 3,
        },
      ],
    };

    const { phases } = runResponseSchema.parse(toRunResponse(named));

    expect(phases).toEqual([
      {
        position: 0,
        itemId: null,
        kind: 'work',
        state: 'running',
        verdict: null,
        findings: [],
        summary: null,
        checkpointComment: null,
        rounds: [],
        agent: {
          name: 'default-codex',
          source: 'built_in',
          commit: null,
          provider: 'codex',
          model: 'default',
          skills: ['notes', 'lint'],
        },
        stepsUsed: 3,
        usage: null,
        parts: [],
      },
    ]);
  });

  it('shows no send-backs for a Run started with an agent, and the count and limit for a Workflow Run', () => {
    expect(runResponseSchema.parse(toRunResponse(run)).sendBacks).toBeNull();

    const flow = { name: 'flow', commit: 'c'.repeat(40), items: [] };
    const counted = runResponseSchema.parse(
      toRunResponse({ ...run, workflow: flow, sendBack: { used: 1, limit: 2 } }),
    );

    expect(counted.sendBacks).toEqual({ used: 1, limit: 2 });
    expect(toRunListItem(run)).not.toHaveProperty('sendBacks');
  });

  it('lists the rounds of a Phase: the earlier ones, then the current one when it has a result', () => {
    const finding = { text: 'Fix it.', file: 'a.ts', line: 2 };
    const reviewed = {
      ...run.phases[0]!,
      kind: 'review' as const,
      state: 'done' as const,
      verdict: 'approved' as const,
      findings: [] as { text: string }[],
      summary: 'Looks right now.',
      rounds: [
        {
          round: 1,
          summary: 'Not yet.',
          verdict: 'changes_requested' as const,
          findings: [finding],
        },
      ],
    };

    const { phases } = runResponseSchema.parse(toRunResponse({ ...run, phases: [reviewed] }));

    expect(phases![0]!.rounds).toEqual([
      {
        round: 1,
        summary: 'Not yet.',
        verdict: 'changes_requested',
        findings: [finding],
        usage: null,
      },
      { round: 2, summary: 'Looks right now.', verdict: 'approved', findings: [], usage: null },
    ]);
  });

  it('lists no current round for a Phase that has no result yet in its round', () => {
    const waiting = {
      ...run.phases[0]!,
      state: 'running' as const,
      rounds: [{ round: 1, summary: 'Built.', verdict: null, findings: [] }],
    };

    const { phases } = runResponseSchema.parse(toRunResponse({ ...run, phases: [waiting] }));

    expect(phases![0]!.rounds).toEqual([
      { round: 1, summary: 'Built.', verdict: null, findings: [], usage: null },
    ]);
  });

  it('leaves the Phases and the recorded Workflow out of a list of Runs', () => {
    expect(toRunListItem(run)).not.toHaveProperty('phases');
    expect(toRunListItem(run)).not.toHaveProperty('workflow');
  });

  it('names the Workflow a Run started with, with its items in a single Run', () => {
    const items = [
      { id: 'build', kind: 'work' as const, agent: 'builder', instructions: 'Keep it small.' },
      { id: 'look', kind: 'checkpoint' as const, text: 'Look at it.' },
    ];
    const flow = { name: 'flow', commit: 'c'.repeat(40), items };

    const single = runResponseSchema.parse(toRunResponse({ ...run, workflow: flow }));

    expect(single.workflowName).toBe('flow');
    expect(single.workflow).toEqual(flow);
    expect(toRunListItem({ ...run, workflow: flow })).toMatchObject({ workflowName: 'flow' });
  });

  it('has no Workflow for a Run started with an agent', () => {
    expect(runResponseSchema.parse(toRunResponse(run))).toMatchObject({
      workflowName: null,
      workflow: null,
    });
  });
});

describe('Run response: resuming after the usage limit', () => {
  it('shows a resumable Run as resumable, and any other without the field', () => {
    expect(runResponseSchema.parse(toRunResponse({ ...run, resumable: true })).resumable).toBe(
      true,
    );
    expect(toRunResponse(run)).not.toHaveProperty('resumable');
  });
});

describe('Run response: Follow-ups', () => {
  const C1 = 'c'.repeat(40);
  const C2 = 'd'.repeat(40);
  const C3 = 'e'.repeat(40);
  const followedUp = {
    ...run,
    state: 'running' as const,
    workingCopy: {
      runBranch: 'agent/x-r0b8e5c2d',
      commits: [
        { id: C1, subject: 'First' },
        { id: C2, subject: 'Second' },
        { id: C3, subject: 'Third' },
      ],
      hasUncommittedChanges: false,
    },
    pullRequest: { url: 'https://github.com/acme/shop/pull/7', number: 7 },
    commitsPushed: [true, true, false] as readonly boolean[] | null,
    stepCount: 4,
    stepsInPart: 1,
    followUpCount: 1,
    messages: [{ kind: 'follow_up' as const, text: 'Also add tests.', at: T2 }],
  };

  it('marks the commits up to the pushed one as pushed, later ones as only in the Working copy', () => {
    const response = runResponseSchema.parse(toRunResponse(followedUp));
    expect(response.commits).toEqual([
      { id: C1, subject: 'First', pushed: true },
      { id: C2, subject: 'Second', pushed: true },
      { id: C3, subject: 'Third', pushed: false },
    ]);
    expect(
      toRunResponse({ ...followedUp, commitsPushed: [false, false, false] }).commits?.map(
        (c) => c.pushed,
      ),
    ).toEqual([false, false, false]);
  });

  it('shows the Follow-up in the conversation, the step totals, the count and the kept pull request', () => {
    const response = runResponseSchema.parse(toRunResponse(followedUp));
    expect(response.messages?.at(-1)).toEqual({
      role: 'operator',
      kind: 'follow_up',
      text: 'Also add tests.',
      at: T2.toISOString(),
    });
    expect(response.steps).toEqual({ used: 4, usedInPart: 1 });
    expect(response.limits.maxTotalSteps).toBe(50);
    expect(response.followUps).toBe(1);
    expect(response.pullRequest).toEqual({ url: 'https://github.com/acme/shop/pull/7', number: 7 });
    expect(toRunListItem(followedUp).followUps).toBe(1);
  });

  it('says how many open findings a Follow-up carried, and shows none of them', () => {
    const handed = {
      phase: 0,
      items: [{ text: 'Wrong.' }, { text: 'Also wrong.', file: 'a.ts', line: 1 }],
      report: 'Close.',
    };
    const response = runResponseSchema.parse(
      toRunResponse({
        ...followedUp,
        messages: [{ kind: 'follow_up' as const, text: '', at: T2, findings: handed }],
      }),
    );

    expect(response.messages?.at(-1)).toEqual({
      role: 'operator',
      kind: 'follow_up',
      text: '',
      findingsHanded: 2,
      at: T2.toISOString(),
    });
  });

  it('leaves the pushed state unknown when the pushed commit is not listed', () => {
    const response = runResponseSchema.parse(toRunResponse({ ...followedUp, commitsPushed: null }));
    expect(response.commits?.every((commit) => !('pushed' in commit))).toBe(true);
  });

  it("shows a part's end as Studio's record", () => {
    const response = runResponseSchema.parse(
      toRunResponse({
        ...followedUp,
        messages: [
          {
            kind: 'part_end',
            state: 'cancelled',
            failureCode: null,
            delivery: null,
            detail: 'Cancelled by the operator.',
            at: T1,
          },
          { kind: 'follow_up', text: 'Also add tests.', at: T2 },
        ],
      }),
    );
    expect(response.messages?.[1]).toEqual({
      role: 'studio',
      kind: 'part_end',
      text: 'Cancelled by the operator.',
      end: { state: 'cancelled' },
      at: T1.toISOString(),
    });
  });

  it('carries the eligibility only when given: allowed, or refused with the reason', () => {
    expect(toRunResponse(followedUp).followUp).toBeUndefined();
    expect(toRunResponse(followedUp, { followUp: { allowed: true } }).followUp).toEqual({
      allowed: true,
    });
    const refused = runResponseSchema.parse(
      toRunResponse(followedUp, { followUp: { allowed: false, reason: 'step_total_reached' } }),
    );
    expect(refused.followUp).toEqual({ allowed: false, reason: 'step_total_reached' });
  });

  it('says until when the Run is open to Follow-ups, when it is', () => {
    const open = runResponseSchema.parse(
      toRunResponse(followedUp, { followUp: { allowed: true, openUntil: T2 } }),
    );
    expect(open.followUp).toEqual({ allowed: true, openUntil: T2.toISOString() });
    const waiting = runResponseSchema.parse(
      toRunResponse(followedUp, {
        followUp: { allowed: false, reason: 'worker_unavailable', openUntil: T2 },
      }),
    );
    expect(waiting.followUp).toEqual({
      allowed: false,
      reason: 'worker_unavailable',
      openUntil: T2.toISOString(),
    });
  });
});

describe('Run response: pull request state', () => {
  const REFRESHED = new Date('2026-11-16T12:00:00.000Z');
  const withPullRequest = (status: Partial<typeof NO_PULL_REQUEST_STATUS>) => ({
    ...run,
    pullRequest: { url: 'https://github.com/acme/shop/pull/7', number: 7 },
    pullRequestStatus: { ...NO_PULL_REQUEST_STATUS, ...status },
  });

  it('carries only the number and link until a lookup succeeded', () => {
    const response = runResponseSchema.parse(toRunResponse(withPullRequest({})));
    expect(response.pullRequest).toEqual({
      url: 'https://github.com/acme/shop/pull/7',
      number: 7,
    });
  });

  it('shows when Studio closed the pull request, and what is left of the Run branch', () => {
    const closed = new Date('2026-11-21T12:00:00.000Z');
    const done = runResponseSchema.parse(
      toRunResponse(
        withPullRequest({
          state: 'closed',
          closedFromStudioAt: closed,
          runBranchDeletedAt: closed,
        }),
      ),
    );
    expect(done.pullRequest).toMatchObject({
      state: 'closed',
      closedFromStudioAt: closed.toISOString(),
      runBranchDeletedAt: closed.toISOString(),
    });

    const left = runResponseSchema.parse(
      toRunResponse(
        withPullRequest({
          state: 'closed',
          closedFromStudioAt: closed,
          runBranchDeletionFailure: 'Branch is protected.',
        }),
      ),
    );
    expect(left.pullRequest).toMatchObject({ runBranchDeletionFailure: 'Branch is protected.' });
    expect(left.pullRequest).not.toHaveProperty('runBranchDeletedAt');
  });

  it('shows the state, the branch position, the merge verdict and when it was read', () => {
    const response = runResponseSchema.parse(
      toRunResponse(
        withPullRequest({
          state: 'draft',
          behindBy: 2,
          aheadBy: 3,
          mergeable: false,
          refreshedAt: REFRESHED,
        }),
      ),
    );
    expect(response.pullRequest).toEqual({
      url: 'https://github.com/acme/shop/pull/7',
      number: 7,
      state: 'draft',
      behindBy: 2,
      aheadBy: 3,
      mergeable: false,
      refreshedAt: '2026-11-16T12:00:00.000Z',
    });
  });

  it('keeps the last known state next to why the latest refresh failed, and when it retries', () => {
    const retryAt = new Date('2026-11-16T12:05:00.000Z');
    const response = runResponseSchema.parse(
      toRunResponse(
        withPullRequest({
          state: 'open',
          refreshedAt: REFRESHED,
          refreshError: 'GitHub asked to wait.',
          retryAt,
          refresh: 'refreshing',
        }),
      ),
    );
    expect(response.pullRequest).toMatchObject({
      state: 'open',
      refreshError: 'GitHub asked to wait.',
      retryAt: '2026-11-16T12:05:00.000Z',
      refreshing: true,
    });
  });

  it('says a waiting refresh is under way, or that no agent worker is connected to carry it out', () => {
    const refreshing = withPullRequest({ state: 'open', refresh: 'refreshing' });
    const waiting = withPullRequest({ state: 'open', refresh: 'no_worker' });
    expect(toRunResponse(refreshing).pullRequest?.refreshing).toBe(true);
    const noWorker = toRunResponse(waiting).pullRequest;
    expect(noWorker?.refreshing).toBeUndefined();
    expect(noWorker?.refreshError).toBe(NO_WORKER_FOR_REFRESH);
    expect(
      toRunResponse(withPullRequest({ state: 'open' })).pullRequest?.refreshError,
    ).toBeUndefined();
  });

  describe('Pull request checks', () => {
    const COMMIT = 'c'.repeat(40);
    const checks = [
      { name: 'build', state: 'passed' as const, durationSeconds: 61, url: 'https://ci.test/1' },
      { name: 'lint', state: 'failed' as const, url: 'https://ci.test/2' },
    ];
    const read = (status: Parameters<typeof withPullRequest>[0]) =>
      runResponseSchema.parse(toRunResponse(withPullRequest(status))).pullRequest!;

    it('lists the checks with their commit, and nothing before they were read', () => {
      expect(read({})).not.toHaveProperty('checks');
      expect(read({ state: 'open', checks: { commit: COMMIT, checks } })).toMatchObject({
        checksCommit: COMMIT,
        checks,
      });
      expect(read({ state: 'open', checks: { commit: COMMIT, checks: [] } })).toMatchObject({
        checksCommit: COMMIT,
        checks: [],
      });
    });

    it('says when GitHub would not tell the checks', () => {
      const card = read({ state: 'open', checks: { unavailable: true } });

      expect(card.checksUnavailable).toBe(true);
      expect(card).not.toHaveProperty('checks');
    });

    it('says when the checks belong to another commit than the latest pushed one', () => {
      const status = { state: 'open' as const, checks: { commit: COMMIT, checks } };

      expect(read(status)).not.toHaveProperty('checksOtherCommit');
      expect(read({ ...status, checksOnOtherCommit: true }).checksOtherCommit).toBe(true);
    });

    it('shows where the preparation of the failing checks stands', () => {
      const base = { state: 'open' as const };

      expect(read(base)).not.toHaveProperty('failingChecksPreparation');
      expect(read({ ...base, preparation: 'preparing' }).failingChecksPreparation).toEqual({
        state: 'preparing',
      });
      expect(read({ ...base, preparation: 'ready' }).failingChecksPreparation).toEqual({
        state: 'ready',
      });
      expect(
        read({ ...base, preparation: 'failed', prepareError: 'The log is gone.' })
          .failingChecksPreparation,
      ).toEqual({ state: 'failed', error: 'The log is gone.' });
    });

    it('says no agent worker is connected instead of preparing for ever', () => {
      const card = read({ state: 'open', preparation: 'no_worker' });

      expect(card.failingChecksPreparation).toEqual({
        state: 'failed',
        error: expect.stringContaining('not connected'),
      });
    });

    it('marks a Follow-up message that was prepared from checks', () => {
      const answer = toRunResponse({
        ...withPullRequest({}),
        messages: [
          { kind: 'follow_up', text: 'Fix it.', at: REFRESHED, source: 'pull_request_checks' },
          { kind: 'follow_up', text: 'Also this.', at: REFRESHED },
        ],
      });

      const [, prepared, written] = answer.messages!;
      expect(prepared).toMatchObject({ kind: 'follow_up', source: 'pull_request_checks' });
      expect(written).not.toHaveProperty('source');
    });
  });

  it('shows the state in a list too, and leaves a Run without a pull request alone', () => {
    expect(
      toRunListItem(withPullRequest({ state: 'merged', refreshedAt: REFRESHED })).pullRequest
        ?.state,
    ).toBe('merged');
    expect(toRunResponse(run).pullRequest).toBeUndefined();
  });
});

describe('Run response: Token usage', () => {
  it('says "not recorded" with null', () => {
    expect(runResponseSchema.parse(toRunResponse(run)).usage).toBeNull();
  });

  it('shows the totals as numbers and the price date as text', () => {
    const usage = {
      inputTokens: 1200,
      outputTokens: 300,
      cacheReadTokens: 800,
      cacheWriteTokens: 0,
      estimatedCostUsd: 0.0123,
      complete: false,
      costComplete: false,
      pricesAsOf: '2026-12-01',
    };

    expect(runResponseSchema.parse(toRunResponse({ ...run, usage })).usage).toEqual(usage);
  });

  it('refuses a figure that is not a number', () => {
    const usage = { ...run, usage: { inputTokens: '1' } };

    expect(runResponseSchema.safeParse(toRunResponse(usage as never)).success).toBe(false);
  });
});

describe('Run response: Token usage per Phase', () => {
  const figures = (inputTokens: number) => ({
    inputTokens,
    outputTokens: 10,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    estimatedCostUsd: 0.5,
    complete: true,
    costComplete: true,
    pricesAsOf: '2026-12-01',
  });
  const twoRounds = {
    ...run,
    phases: [
      {
        ...run.phases[0]!,
        rounds: [{ round: 1, summary: 'Built.', verdict: null, findings: [] }],
        summary: 'Built again.',
      },
    ],
    phaseUsage: [
      {
        usage: figures(300),
        parts: [
          {
            part: 0,
            kind: 'first' as const,
            usage: figures(300),
            rounds: [
              { round: 1, usage: figures(100), firstStep: 1, steps: 1 },
              { round: 2, usage: figures(200), firstStep: 3, steps: 2 },
            ],
          },
        ],
        currentRounds: [
          { round: 1, usage: figures(100), firstStep: 1, steps: 1 },
          { round: 2, usage: figures(200), firstStep: 3, steps: 2 },
        ],
      },
    ],
  };

  it('gives a Phase its total, its parts, and each of its rounds its figures', () => {
    const [phase] = runResponseSchema.parse(toRunResponse(twoRounds)).phases!;

    expect(phase!.usage).toEqual(figures(300));
    expect(phase!.parts).toEqual(twoRounds.phaseUsage[0]!.parts);
    expect(phase!.rounds.map((round) => [round.round, round.usage?.inputTokens])).toEqual([
      [1, 100],
      [2, 200],
    ]);
  });

  it('names the Run step each round of a part began at, so entries can be put in time order', () => {
    const [phase] = runResponseSchema.parse(toRunResponse(twoRounds)).phases!;

    expect(
      phase!.parts[0]!.rounds.map(({ round, firstStep, steps }) => [round, firstStep, steps]),
    ).toEqual([
      [1, 1, 1],
      [2, 3, 2],
    ]);
  });

  it('carries what the operator wrote at the Checkpoint before a Phase, as plain text', () => {
    const told = {
      ...twoRounds,
      phases: [{ ...twoRounds.phases[0]!, checkpointComment: '<b>Keep it short.</b>' }],
    };

    const [phase] = runResponseSchema.parse(toRunResponse(told)).phases!;

    expect(phase!.checkpointComment).toBe('<b>Keep it short.</b>');
  });

  it('bounds the Checkpoint comment at what the Run keeps', () => {
    const long = (length: number) => ({
      ...twoRounds,
      phases: [{ ...twoRounds.phases[0]!, checkpointComment: 'x'.repeat(length) }],
    });

    expect(runResponseSchema.safeParse(toRunResponse(long(20_000))).success).toBe(true);
    expect(runResponseSchema.safeParse(toRunResponse(long(20_001))).success).toBe(false);
  });

  it('says a Phase without figures has none: null, and no parts, not zeros', () => {
    const [phase] = runResponseSchema.parse(toRunResponse(run)).phases!;

    expect(phase).toMatchObject({ usage: null, parts: [] });
  });

  it('has no figures for a round the Run took no step in', () => {
    const noRoundFigures = {
      ...twoRounds,
      phaseUsage: [{ ...twoRounds.phaseUsage[0]!, currentRounds: [] }],
    };

    const [phase] = runResponseSchema.parse(toRunResponse(noRoundFigures)).phases!;

    expect(phase!.rounds.map((round) => round.usage)).toEqual([null, null]);
  });

  it('keeps the Phases of a list of Runs out, with their figures', () => {
    expect(toRunListItem(twoRounds)).not.toHaveProperty('phases');
  });

  it('lists the round that is under way once it has a stored step, with its figures', () => {
    const running = {
      ...twoRounds,
      phases: [
        {
          ...run.phases[0]!,
          state: 'running' as const,
          summary: null,
          rounds: [{ round: 1, summary: 'Built.', verdict: null, findings: [] }],
        },
      ],
    };

    const [phase] = runResponseSchema.parse(toRunResponse(running)).phases!;

    expect(
      phase!.rounds.map((round) => [round.round, round.usage?.inputTokens, round.summary]),
    ).toEqual([
      [1, 100, 'Built.'],
      [2, 200, null],
    ]);
  });

  it('lists no round under way for a Phase that has not been sent back', () => {
    const first = { ...twoRounds, phases: [{ ...run.phases[0]!, summary: null, rounds: [] }] };

    const [phase] = runResponseSchema.parse(toRunResponse(first)).phases!;

    expect(phase!.rounds).toEqual([]);
  });
});

describe('Run response: Run steps', () => {
  const steps = [
    {
      index: 1,
      phase: 0,
      part: 0,
      round: 1,
      startedAt: T0,
      finishedAt: T1,
      durationMs: 300_000,
      outcome: 'done' as const,
      usage: {
        inputTokens: 120,
        outputTokens: 30,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: 0.25,
        complete: true,
        costComplete: true,
        pricesAsOf: null,
      },
    },
    {
      index: 2,
      startedAt: T1,
      finishedAt: null,
      durationMs: null,
      outcome: 'working' as const,
      usage: null,
    },
  ];

  it('lists the steps with ISO times, leaving out what a step has no row for', () => {
    const response = runResponseSchema.parse(toRunResponse(run, { runSteps: steps }));

    expect(response.runSteps).toEqual([
      {
        index: 1,
        phase: 0,
        part: 0,
        round: 1,
        startedAt: T0.toISOString(),
        finishedAt: T1.toISOString(),
        durationMs: 300_000,
        outcome: 'done',
        usage: steps[0]!.usage,
      },
      {
        index: 2,
        startedAt: T1.toISOString(),
        finishedAt: null,
        durationMs: null,
        outcome: 'working',
        usage: null,
      },
    ]);
  });

  it('carries the step budget when it was read, and leaves it out of a list item', () => {
    expect(runResponseSchema.parse(toRunResponse(run, { stepBudget: 7 })).stepBudget).toBe(7);
    expect(toRunResponse(run)).not.toHaveProperty('stepBudget');
    expect(toRunListItem({ ...run })).not.toHaveProperty('stepBudget');
  });

  it('leaves the steps out of the answer when none were read, and out of a list item', () => {
    expect(toRunResponse(run)).not.toHaveProperty('runSteps');
    expect(toRunListItem({ ...run })).not.toHaveProperty('runSteps');
  });
});

describe('the MCP servers of a Run in the answer', () => {
  const servers = [
    { name: 'docs', reachable: true, hasToken: true },
    { name: 'wiki', reachable: null, hasToken: false },
  ];

  it('shows the servers by name with what is known of them in a single-Run answer', () => {
    expect(toRunResponse({ ...run, mcpServers: servers }).mcpServers).toEqual(servers);
  });

  it('shows an empty list for a Run without servers, and never an address', () => {
    const answer = toRunResponse({ ...run, mcpServers: [] });

    expect(answer.mcpServers).toEqual([]);
    expect(JSON.stringify(toRunResponse({ ...run, mcpServers: servers }))).not.toContain('https');
  });

  it('says which servers had a token, and holds no token and no reference to one', () => {
    const answer = toRunResponse({
      ...run,
      mcpServers: servers.map((server) => ({ ...server, token: 'fake-token-1' })),
    });

    expect(answer.mcpServers?.map((server) => server.hasToken)).toEqual([true, false]);
    expect(JSON.stringify(answer)).not.toContain('fake-token-1');
    expect(answer.mcpServers?.[0]).toEqual({ name: 'docs', reachable: true, hasToken: true });
  });

  it('leaves them out of a list item', () => {
    expect(toRunListItem({ ...run, mcpServers: servers })).not.toHaveProperty('mcpServers');
  });

  it('gives a row the number and the link of its Issue, never its title, or null', () => {
    const issued = {
      ...run,
      issue: {
        number: 12,
        title: 'Add pagination',
        url: 'https://github.com/acme/shop/issues/12',
        comments: { count: 2, authors: ['octo', 'hubot'] },
      },
    };

    expect(toRunListItem(issued).issue).toEqual({
      number: 12,
      url: 'https://github.com/acme/shop/issues/12',
    });
    expect(toRunResponse(issued).issue).toMatchObject({
      title: 'Add pagination',
      comments: { count: 2, authors: ['octo', 'hubot'] },
    });
    expect(toRunListItem({ ...run, issue: null }).issue).toBeNull();
    expect(toRunListItem(run).issue).toBeNull();
  });
});
