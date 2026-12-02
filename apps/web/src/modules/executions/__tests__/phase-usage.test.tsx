import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PhaseUsageLine } from '../components/phase-usage';
import type { RunUsageOutput } from '../../../platform/api';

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

  it('shows only the Estimated cost on a collapsed line, in the same states', () => {
    const only = (usage: RunUsageOutput | null, recorded = true) => {
      const { container } = render(
        <PhaseUsageLine usage={usage} recorded={recorded} figure="cost" />,
      );
      return container.textContent;
    };

    expect(only(EXACT)).toBe('est. $0.1234');
    expect(only(null)).toBe('No figures');
    expect(only(null, false)).toBe('Tokens not recorded');
    expect(only({ ...EXACT, complete: false, costComplete: false })).toBe(
      'est. $0.1234 (incomplete)',
    );
  });
});
