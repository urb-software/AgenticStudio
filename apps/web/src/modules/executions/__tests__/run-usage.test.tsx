import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RunDetail } from '..';
import { RunRows } from '../components/run-rows';
import { RunUsageFacts, RunUsageInline } from '../components/run-usage';
import type { RunUsageOutput } from '../../../platform/api';
import { aRun, fakeRunsApi } from './fake-runs-api';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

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
const NONE_YET: RunUsageOutput = {
  ...EXACT,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  estimatedCostUsd: null,
  costComplete: true,
  pricesAsOf: null,
};

const inline = (usage: RunUsageOutput | null) => {
  const { container } = render(<RunUsageInline usage={usage} />);
  return container.textContent;
};

describe('the Token usage of a Run in a list', () => {
  it('shows the total tokens and the Estimated cost as an estimate', () => {
    expect(inline(EXACT)).toBe('55,500 tokens · est. $0.1234');
  });

  it('says "not recorded" for a Run that finished before usage was recorded', () => {
    expect(inline(null)).toBe('Tokens not recorded');
  });

  it('says nothing was used yet for a recorded Run without a step', () => {
    expect(inline(NONE_YET)).toBe('No tokens yet');
  });

  it('marks a total that misses a Run step as incomplete', () => {
    expect(inline({ ...EXACT, complete: false, costComplete: false })).toBe(
      '55,500 tokens (incomplete) · est. $0.1234 (incomplete)',
    );
  });

  it('says "no price" when no step has a price, and marks a partly priced cost incomplete', () => {
    expect(
      inline({ ...EXACT, estimatedCostUsd: null, costComplete: false, pricesAsOf: null }),
    ).toBe('55,500 tokens · no price');
    expect(inline({ ...EXACT, costComplete: false })).toBe(
      '55,500 tokens · est. $0.1234 (incomplete: a step has no price)',
    );
    expect(inline({ ...EXACT, complete: false, estimatedCostUsd: null, costComplete: false })).toBe(
      '55,500 tokens (incomplete) · cost incomplete',
    );
  });

  it('shows a very small estimate with enough digits to be non-zero', () => {
    expect(inline({ ...EXACT, estimatedCostUsd: 0.00007 })).toContain('est. $0.0001');
    expect(inline({ ...EXACT, estimatedCostUsd: 12.3456 })).toContain('est. $12.35');
  });
});

describe('the Token usage of a Run page', () => {
  const facts = (usage: RunUsageOutput | null) => {
    const { container } = render(
      <dl>
        <RunUsageFacts usage={usage} />
      </dl>,
    );
    return container;
  };

  it('splits the tokens into the four kinds and labels the cost an estimate at list price', () => {
    const container = facts(EXACT);

    const text = container.textContent ?? '';
    expect(text).toContain('Input12,000');
    expect(text).toContain('Output3,000');
    expect(text).toContain('Cache read40,000');
    expect(text).toContain('Cache write500');
    expect(text).toContain('Total55,500');
    expect(text).toContain('$0.1234');
    expect(text).toContain('Estimate at list price, prices of 2026-12-01');
    expect(text).not.toMatch(/incomplete|no price|not recorded/i);
  });

  it('says "not recorded" in both places for an older Run', () => {
    const container = facts(null);

    const terms = [...container.querySelectorAll('dt')].map((term) => term.textContent);
    expect(terms).toEqual(['Tokens', 'Estimated cost']);
    expect([...container.querySelectorAll('dd')].map((value) => value.textContent)).toEqual([
      'Not recorded',
      'Not recorded',
    ]);
  });

  it('says no Run step has reported yet for a new Run', () => {
    const container = facts(NONE_YET);

    expect(container.textContent).toContain('None yet');
    expect(container.textContent).not.toContain('$');
  });

  it('warns that incomplete totals are lower than the truth', () => {
    const container = facts({ ...EXACT, complete: false, costComplete: false });

    expect(container.textContent).toContain('Incomplete');
    expect(container.textContent).toContain('at least');
    expect(container.textContent).toContain('no figures');
  });

  it('says "no price" instead of a cost when the model of every priced step is unknown', () => {
    const container = facts({
      ...EXACT,
      estimatedCostUsd: null,
      costComplete: false,
      pricesAsOf: null,
    });

    expect(container.textContent).toContain('No price');
    expect(container.textContent).not.toContain('Estimate at list price');
  });

  it('marks a cost that misses the steps without a price as incomplete', () => {
    const container = facts({ ...EXACT, costComplete: false });

    expect(container.textContent).toContain('$0.1234');
    expect(container.textContent).toMatch(/Incomplete: .*no price/);
  });

  it("names the CLI's own figure when no price table was used", () => {
    const container = facts({ ...EXACT, pricesAsOf: null });

    expect(container.textContent).toContain('Estimate, as reported by the CLI');
    expect(container.textContent).not.toContain('at list price');
  });

  it('renders the figures as text only, whatever the numbers hold', () => {
    const container = facts({ ...EXACT, pricesAsOf: '<img src=x onerror=alert(1)>' });

    expect(container.querySelector('img')).toBeNull();
  });
});

describe('Token usage on the Run page and in the Runs list', () => {
  const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

  it('shows the Run its Token usage with no axe violations', async () => {
    const run = aRun({ state: 'succeeded', usage: EXACT });
    fakeRunsApi([run]);
    const { container } = render(
      <QueryClientProvider client={client()}>
        <RunDetail runId={run.id} />
      </QueryClientProvider>,
    );

    const total = await screen.findByText('55,500');
    const details = total.closest('dl')!.parentElement!.closest('dl')!;
    expect(within(details).getByText('Estimated cost')).toBeTruthy();
    expect(within(details).getByText('$0.1234')).toBeTruthy();
    await expect(container).toHaveNoAxeViolations();
  });

  it('shows each Run of the list its tokens and cost, and "not recorded" for an older Run', () => {
    const newer = aRun({ usage: EXACT });
    const older = aRun({ usage: null });
    const { container } = render(<RunRows runs={[newer, older]} now={Date.now()} label="Runs" />);

    const rows = container.querySelectorAll('li');
    expect(rows[0]!.textContent).toContain('55,500 tokens · est. $0.1234');
    expect(rows[1]!.textContent).toContain('Tokens not recorded');
  });
});
