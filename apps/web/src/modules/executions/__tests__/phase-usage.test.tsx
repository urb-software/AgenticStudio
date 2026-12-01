import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RunDetail } from '..';
import { PhaseUsageLine } from '../components/phase-usage';
import type { RunOutput, RunUsageOutput } from '../../../platform/api';
import { aRun, fakeRunsApi } from './fake-runs-api';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

type Phase = NonNullable<RunOutput['phases']>[number];

const EXACT: RunUsageOutput = {
  inputTokens: 12_000,
  outputTokens: 3_000,
  cacheReadTokens: 40_000,
  cacheWriteTokens: 500,
  estimatedCostUsd: 0.1234,
  complete: true,
  costComplete: true,
  pricesAsOf: '2026-12-01',
};
const small = (inputTokens: number, estimatedCostUsd: number): RunUsageOutput => ({
  ...EXACT,
  inputTokens,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  estimatedCostUsd,
});

const line = (usage: RunUsageOutput | null, recorded = true) => {
  const { container } = render(<PhaseUsageLine usage={usage} recorded={recorded} />);
  return container.textContent;
};

describe('the Token usage of a Phase, a part or a round', () => {
  it('shows the tokens and the Estimated cost as an estimate', () => {
    expect(line(EXACT)).toBe('55,500 tokens · est. $0.1234');
  });

  it('says "no figures", never zero, for a Phase that has none', () => {
    expect(line(null)).toBe('No figures');
  });

  it('says "not recorded" for a Run that never recorded usage', () => {
    expect(line(null, false)).toBe('Tokens not recorded');
  });

  it('marks a Phase that misses a Run step as incomplete', () => {
    expect(line({ ...EXACT, complete: false, costComplete: false })).toBe(
      '55,500 tokens (incomplete) · est. $0.1234 (incomplete)',
    );
  });

  it('says "no price" when no Run step of the Phase has a price', () => {
    expect(line({ ...EXACT, estimatedCostUsd: null, costComplete: false, pricesAsOf: null })).toBe(
      '55,500 tokens · no price',
    );
  });

  it('says its Run steps reported nothing, not that it used zero tokens', () => {
    const nothing = {
      ...EXACT,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      estimatedCostUsd: null,
      complete: false,
      costComplete: false,
      pricesAsOf: null,
    };

    expect(line(nothing)).toBe('No figures reported (incomplete)');
  });
});

describe('Run page: the Token usage of each Phase', () => {
  const agent = (name: string, provider: 'codex' | 'claude_code', model: string) => ({
    name,
    source: 'definitions' as const,
    commit: 'c'.repeat(40),
    provider,
    model,
    skills: [] as string[],
  });
  const phase = (position: number, patch: Partial<Phase> = {}): Phase => ({
    position,
    itemId: ['build', 'check', 'ship'][position]!,
    kind: position === 1 ? 'review' : 'work',
    state: 'done',
    verdict: null,
    findings: [],
    summary: 'Done.',
    rounds: [],
    agent:
      position === 1
        ? agent('reviewer', 'claude_code', 'claude-sonnet-5-5')
        : agent('builder', 'codex', 'gpt-6.2-sol'),
    stepsUsed: 1,
    usage: null,
    parts: [],
    ...patch,
  });
  const run = (phases: Phase[], more: Partial<RunOutput> = {}) =>
    aRun({
      state: 'running',
      workflowName: 'ship',
      workflow: {
        name: 'ship',
        commit: 'c'.repeat(40),
        items: [
          { id: 'build', kind: 'work', agent: 'builder' },
          { id: 'check', kind: 'review', agent: 'reviewer' },
          { id: 'ship', kind: 'work', agent: 'builder' },
        ].slice(0, phases.length) as never,
      },
      phases,
      usage: EXACT,
      ...more,
    });
  const renderRun = async (value: RunOutput) => {
    fakeRunsApi([value]);
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RunDetail runId={value.id} />
      </QueryClientProvider>,
    );
    return within(await screen.findByRole('region', { name: 'Phases of ship' }));
  };

  it("shows each Phase's usage beside its agent and model, and the Workflow total with them", async () => {
    const card = await renderRun(
      run([phase(0, { usage: small(1000, 0.1) }), phase(1, { usage: small(2000, 0.2) })]),
    );

    const [build, check] = card.getAllByTestId('run-phase');
    expect(within(build!).getByTestId('run-phase-usage').textContent).toContain(
      '1,000 tokens · est. $0.1000',
    );
    expect(build!.textContent).toContain('gpt-6.2-sol');
    expect(within(check!).getByTestId('run-phase-usage').textContent).toContain(
      '2,000 tokens · est. $0.2000',
    );
    expect(check!.textContent).toContain('claude-sonnet-5-5');
    expect(card.getByTestId('run-workflow-usage').textContent).toBe(
      'Workflow total: 55,500 tokens · est. $0.1234',
    );
  });

  it('shows no figures, not zero, for a Phase that did not start', async () => {
    const card = await renderRun(
      run([phase(0, { usage: small(1000, 0.1) }), phase(1, { state: 'pending', summary: null })]),
    );

    const [, waiting] = card.getAllByTestId('run-phase');
    expect(within(waiting!).getByTestId('run-phase-usage').textContent).toContain('No figures');
    expect(within(waiting!).getByTestId('run-phase-usage').textContent).not.toContain('0 tokens');
  });

  it('says "not recorded" for a Phase of a Run that never recorded usage', async () => {
    const card = await renderRun(run([phase(0)], { usage: null }));

    expect(card.getByTestId('run-phase-usage').textContent).toContain('Tokens not recorded');
    expect(card.getByTestId('run-workflow-usage').textContent).toBe(
      'Workflow total: Tokens not recorded',
    );
  });

  it('shows the figures of each round of a Phase that was sent back, and their sum', async () => {
    const rounds = [
      { round: 1, summary: 'Built.', verdict: null, findings: [], usage: small(1000, 0.1) },
      {
        round: 2,
        summary: 'Fixed.',
        verdict: null,
        findings: [],
        usage: { ...small(3000, 0.3), complete: false, costComplete: false },
      },
    ];
    const card = await renderRun(
      run(
        [
          phase(0, {
            rounds,
            summary: 'Fixed.',
            usage: small(4000, 0.4),
            parts: [{ part: 0, kind: 'first', usage: small(4000, 0.4), rounds: [] }],
          }),
        ],
        { followUps: 0 },
      ),
    );

    const items = await card.findAllByTestId('run-phase-round');
    expect(within(items[0]!).getByTestId('run-round-usage').textContent).toBe(
      '1,000 tokens · est. $0.1000',
    );
    expect(within(items[1]!).getByTestId('run-round-usage').textContent).toBe(
      '3,000 tokens (incomplete) · est. $0.3000 (incomplete)',
    );
    expect(card.getByTestId('run-rounds-sum').textContent).toBe(
      'All rounds: 4,000 tokens · est. $0.4000',
    );
  });

  it('shows a round that took no Run step yet as having no figures', async () => {
    const card = await renderRun(
      run(
        [
          phase(0, {
            state: 'running',
            summary: null,
            rounds: [
              { round: 1, summary: 'Built.', verdict: null, findings: [], usage: small(1000, 0.1) },
            ],
            usage: small(1000, 0.1),
          }),
        ],
        { followUps: 0 },
      ),
    );

    const items = await card.findAllByTestId('run-phase-round');
    expect(within(items.at(-1)!).getByTestId('run-round-usage').textContent).toBe('No figures');
  });

  it('shows the first run and each Follow-up apart', async () => {
    const card = await renderRun(
      run(
        [
          phase(0, {
            usage: small(6000, 0.6),
            parts: [
              { part: 0, kind: 'first', usage: small(1000, 0.1), rounds: [] },
              { part: 1, kind: 'follow_up', usage: small(2000, 0.2), rounds: [] },
              { part: 2, kind: 'bring_up_to_date', usage: small(3000, 0.3), rounds: [] },
            ],
          }),
        ],
        { followUps: 2 },
      ),
    );

    const parts = card.getAllByTestId('run-phase-part');
    expect(parts.map((item) => item.textContent)).toEqual([
      'First run 1,000 tokens · est. $0.1000',
      'Follow-up 1 2,000 tokens · est. $0.2000',
      'Follow-up 2 (bring up to date) 3,000 tokens · est. $0.3000',
    ]);
  });

  it('does not repeat a single first run as a part of its own', async () => {
    const card = await renderRun(
      run([
        phase(0, {
          usage: small(1000, 0.1),
          parts: [{ part: 0, kind: 'first', usage: small(1000, 0.1), rounds: [] }],
        }),
      ]),
    );

    expect(card.queryAllByTestId('run-phase-part')).toHaveLength(0);
  });

  it('shows the rounds of an earlier part with the part', async () => {
    const card = await renderRun(
      run(
        [
          phase(0, {
            usage: small(5000, 0.5),
            parts: [
              {
                part: 0,
                kind: 'first',
                usage: small(3000, 0.3),
                rounds: [
                  { round: 1, usage: small(1000, 0.1) },
                  { round: 2, usage: small(2000, 0.2) },
                ],
              },
              { part: 1, kind: 'follow_up', usage: small(2000, 0.2), rounds: [] },
            ],
          }),
        ],
        { followUps: 1 },
      ),
    );

    const [first] = card.getAllByTestId('run-phase-part');
    expect(
      within(first!)
        .getAllByTestId('run-part-round')
        .map((item) => item.textContent),
    ).toEqual(['Round 1 1,000 tokens · est. $0.1000', 'Round 2 2,000 tokens · est. $0.2000']);
  });

  it('shows the figures of the round under way, so the rows add up to "All rounds"', async () => {
    const card = await renderRun(
      run(
        [
          phase(0, {
            state: 'running',
            summary: null,
            rounds: [
              { round: 1, summary: 'Built.', verdict: null, findings: [], usage: small(1000, 0.1) },
              { round: 2, summary: null, verdict: null, findings: [], usage: small(500, 0.05) },
            ],
            usage: small(1500, 0.15),
            parts: [{ part: 0, kind: 'first', usage: small(1500, 0.15), rounds: [] }],
          }),
        ],
        { followUps: 0 },
      ),
    );

    const items = await card.findAllByTestId('run-phase-round');
    expect(items).toHaveLength(2);
    expect(within(items[1]!).getByTestId('run-round-usage').textContent).toBe(
      '500 tokens · est. $0.0500',
    );
    expect(items[1]!.textContent).toContain('Working now');
    expect(card.getByTestId('run-rounds-sum').textContent).toBe(
      'All rounds: 1,500 tokens · est. $0.1500',
    );
  });

  it('says a lost step belongs to no Phase when only the Workflow total is incomplete', async () => {
    const card = await renderRun(
      run([phase(0, { usage: small(1000, 0.1) })], {
        usage: { ...EXACT, complete: false, costComplete: false },
      }),
    );

    expect(card.getByTestId('run-workflow-usage-note').textContent).toBe(
      'A step ended before it was recorded; it belongs to no Phase.',
    );
  });

  it('gives no such note when a Phase is itself incomplete, or the total is complete', async () => {
    const incomplete = { ...EXACT, complete: false, costComplete: false };
    const card = await renderRun(run([phase(0, { usage: incomplete })], { usage: incomplete }));

    expect(card.queryByTestId('run-workflow-usage-note')).toBeNull();
  });

  it('shows no Phase usage for a Run started with an agent', async () => {
    const agentRun = aRun({ state: 'running', usage: EXACT });
    fakeRunsApi([agentRun]);
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <RunDetail runId={agentRun.id} />
      </QueryClientProvider>,
    );

    await screen.findByText('Cache read');
    expect(screen.queryByTestId('run-phase-usage')).toBeNull();
    expect(screen.queryByTestId('run-workflow-usage')).toBeNull();
  });

  it('has no axe violations', async () => {
    await renderRun(
      run([
        phase(0, {
          usage: small(1000, 0.1),
          parts: [
            { part: 0, kind: 'first', usage: small(500, 0.05), rounds: [] },
            { part: 1, kind: 'follow_up', usage: small(500, 0.05), rounds: [] },
          ],
        }),
        phase(1, { state: 'pending', summary: null }),
      ]),
    );

    await expect(document.body).toHaveNoAxeViolations();
  });
});
