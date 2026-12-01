import { describe, expect, it } from 'vitest';
import { ListPrices } from '../list-prices.js';
import { StepUsage } from '../step-usage.js';

const TABLE = ListPrices.of({
  asOf: '2026-12-01',
  prices: { 'model-a': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 } },
  aliases: { 'model-a-latest': 'model-a' },
});
const NEW = { kind: 'new_session' } as const;
const TOKENS = {
  inputTokens: 1000,
  outputTokens: 500,
  cacheReadTokens: 2000,
  cacheWriteTokens: 400,
};

describe('ListPrices', () => {
  it('prices every kind of token per million, in millionths of a USD', () => {
    expect(TABLE.costOf('model-a', TOKENS)).toEqual({ microUsd: 8200, pricesAsOf: '2026-12-01' });
  });

  it('rounds to a whole millionth', () => {
    const cost = TABLE.costOf('model-a', { ...TOKENS, cacheReadTokens: 1, cacheWriteTokens: 0 });
    expect(Number.isInteger(cost!.microUsd)).toBe(true);
  });

  it('prices an explicitly listed alias, and nothing else', () => {
    expect(TABLE.costOf('model-a-latest', TOKENS)?.microUsd).toBe(8200);
    expect(TABLE.costOf('model-a-2', TOKENS)).toBeNull();
    expect(TABLE.costOf('Model-A', TOKENS)).toBeNull();
    expect(TABLE.costOf('constructor', TOKENS)).toBeNull();
    expect(TABLE.costOf('__proto__', TOKENS)).toBeNull();
  });

  it('prices the models of both Providers by default, and not an unknown one', () => {
    const current = ListPrices.current();
    expect(current.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(current.costOf('claude-sonnet-5-5', TOKENS)).not.toBeNull();
    expect(current.costOf('gpt-6.2-sol', TOKENS)).not.toBeNull();
    expect(current.costOf('default', TOKENS)).toBeNull();
  });
});

describe('StepUsage', () => {
  const reported = { model: 'model-a', ...TOKENS };

  it("takes the CLI's own cost over the table's", () => {
    expect(
      StepUsage.priced({ ...reported, reportedCostUsd: 0.0123 }, TABLE, NEW)!.toData(),
    ).toEqual({
      ...reported,
      costMicroUsd: 12300,
      costSource: 'cli',
      pricesAsOf: null,
      sessionTotals: null,
    });
  });

  it('keeps a CLI cost of zero as a cost', () => {
    expect(
      StepUsage.priced({ ...reported, reportedCostUsd: 0 }, TABLE, NEW)!.toData(),
    ).toMatchObject({
      costMicroUsd: 0,
      costSource: 'cli',
    });
  });

  it('computes the cost from the table when the CLI reports none, with the table date', () => {
    expect(StepUsage.priced(reported, TABLE, NEW)!.toData()).toEqual({
      ...reported,
      costMicroUsd: 8200,
      costSource: 'price_table',
      pricesAsOf: '2026-12-01',
      sessionTotals: null,
    });
  });

  it('has no cost for a model without a price, never a guess', () => {
    expect(StepUsage.priced({ ...reported, model: 'unknown' }, TABLE, NEW)!.toData()).toEqual({
      ...reported,
      model: 'unknown',
      costMicroUsd: null,
      costSource: 'none',
      pricesAsOf: null,
      sessionTotals: null,
    });
  });
});

describe('StepUsage of a CLI that reports the session running total', () => {
  // Upstream, Codex's `turn.completed.usage` is the thread's total, kept across a resume.
  const reported = (total: number) => ({
    model: 'model-a',
    inputTokens: 1000 * total,
    outputTokens: 100 * total,
    cacheReadTokens: 10 * total,
    cacheWriteTokens: 0,
    scope: 'session' as const,
  });
  const own = (n: number) => ({
    inputTokens: 1000 * n,
    outputTokens: 100 * n,
    cacheReadTokens: 10 * n,
    cacheWriteTokens: 0,
  });

  it('takes the total as the step own figures for a step that started its session', () => {
    const usage = StepUsage.priced(reported(3), TABLE, { kind: 'new_session' })!.toData();

    expect(usage).toMatchObject({ ...own(3), sessionTotals: own(3), costSource: 'price_table' });
    // 3000 * 2 + 300 * 10 + 30 * 0.1
    expect(usage.costMicroUsd).toBe(9003);
  });

  it('records the difference from the step before in the same session, and keeps the total', () => {
    const usage = StepUsage.priced(reported(5), TABLE, {
      kind: 'previous',
      totals: own(3),
    })!.toData();

    expect(usage).toMatchObject({ ...own(2), sessionTotals: own(5) });
    expect(usage.costMicroUsd).toBe(6002);
  });

  it('prices from the table on the difference, never with a CLI cost', () => {
    const usage = StepUsage.priced({ ...reported(5), reportedCostUsd: 99 }, TABLE, {
      kind: 'previous',
      totals: own(3),
    })!.toData();

    expect(usage.costSource).toBe('price_table');
  });

  it('has no figures when the step before has no total, or the total went down', () => {
    expect(StepUsage.priced(reported(5), TABLE, { kind: 'previous', totals: null })).toBeNull();
    expect(StepUsage.priced(reported(2), TABLE, { kind: 'previous', totals: own(3) })).toBeNull();
  });

  it('keeps no session total for a CLI that reports each step on its own', () => {
    const usage = StepUsage.priced({ model: 'model-a', ...own(1) }, TABLE, {
      kind: 'previous',
      totals: null,
    })!.toData();

    expect(usage).toMatchObject({ ...own(1), sessionTotals: null });
  });
});
