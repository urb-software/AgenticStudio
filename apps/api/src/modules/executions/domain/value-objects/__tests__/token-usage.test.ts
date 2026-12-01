import { describe, expect, it } from 'vitest';
import { ListPrices } from '../list-prices.js';
import { RunUsage } from '../run-usage.js';
import { StepUsage } from '../step-usage.js';
import type { RunUsageTotals } from '../run-usage.js';

const TABLE = ListPrices.of({
  asOf: '2026-12-01',
  prices: { 'model-a': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 } },
  aliases: { 'model-a-latest': 'model-a' },
});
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
    expect(StepUsage.priced({ ...reported, reportedCostUsd: 0.0123 }, TABLE).toData()).toEqual({
      ...reported,
      costMicroUsd: 12300,
      costSource: 'cli',
      pricesAsOf: null,
    });
  });

  it('keeps a CLI cost of zero as a cost', () => {
    expect(StepUsage.priced({ ...reported, reportedCostUsd: 0 }, TABLE).toData()).toMatchObject({
      costMicroUsd: 0,
      costSource: 'cli',
    });
  });

  it('computes the cost from the table when the CLI reports none, with the table date', () => {
    expect(StepUsage.priced(reported, TABLE).toData()).toEqual({
      ...reported,
      costMicroUsd: 8200,
      costSource: 'price_table',
      pricesAsOf: '2026-12-01',
    });
  });

  it('has no cost for a model without a price, never a guess', () => {
    expect(StepUsage.priced({ ...reported, model: 'unknown' }, TABLE).toData()).toEqual({
      ...reported,
      model: 'unknown',
      costMicroUsd: null,
      costSource: 'none',
      pricesAsOf: null,
    });
  });
});

const usageOf = (...args: Parameters<typeof RunUsage.of>) => RunUsage.of(...args).toView();

describe('RunUsage', () => {
  const totals: RunUsageTotals = {
    steps: 2,
    stepsWithFigures: 2,
    stepsWithCost: 2,
    inputTokens: 30,
    outputTokens: 20,
    cacheReadTokens: 10,
    cacheWriteTokens: 5,
    costMicroUsd: 1_500_000,
    pricesAsOf: '2026-12-01',
  };
  const tracked = { tracked: true, stepsWithoutFigures: 0 };

  it('is "not recorded" for a Run started before recording existed', () => {
    expect(usageOf({ tracked: false, stepsWithoutFigures: 0 }, totals)).toBeNull();
    expect(usageOf({ tracked: false, stepsWithoutFigures: 0 }, undefined)).toBeNull();
  });

  it('adds the steps up and marks a Run whose every step has figures and a cost complete', () => {
    expect(usageOf(tracked, totals)).toEqual({
      inputTokens: 30,
      outputTokens: 20,
      cacheReadTokens: 10,
      cacheWriteTokens: 5,
      estimatedCostUsd: 1.5,
      complete: true,
      costComplete: true,
      pricesAsOf: '2026-12-01',
    });
  });

  it('is empty but complete for a recorded Run without a step yet', () => {
    expect(usageOf(tracked, undefined)).toMatchObject({
      inputTokens: 0,
      estimatedCostUsd: null,
      complete: true,
      pricesAsOf: null,
    });
  });

  it('is incomplete when a step stopped before figures, or was reported without them', () => {
    expect(usageOf({ tracked: true, stepsWithoutFigures: 1 }, totals)).toMatchObject({
      complete: false,
      costComplete: false,
    });
    expect(usageOf(tracked, { ...totals, stepsWithFigures: 1, stepsWithCost: 1 })).toMatchObject({
      complete: false,
      costComplete: false,
      estimatedCostUsd: 1.5,
    });
  });

  it('has an incomplete cost, not an incomplete total, when a step has no price', () => {
    expect(usageOf(tracked, { ...totals, stepsWithCost: 1 })).toMatchObject({
      complete: true,
      costComplete: false,
      estimatedCostUsd: 1.5,
    });
    expect(
      usageOf(tracked, { ...totals, stepsWithCost: 0, costMicroUsd: 0, pricesAsOf: null }),
    ).toMatchObject({ estimatedCostUsd: null, costComplete: false, pricesAsOf: null });
  });
});
