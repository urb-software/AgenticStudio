import { type ListPrices } from './list-prices.js';

/** Where a Run step's cost came from: the CLI's own figure, the price table, or nowhere. */
export type StepCostSource = 'cli' | 'price_table' | 'none';

/** The four token counts of a step, or of an agent session so far. */
export interface StepUsageCounts {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

/** What the worker reported for a Run step, already checked against the worker protocol. */
export interface StepUsageReported extends StepUsageCounts {
  readonly model: string;
  readonly reportedCostUsd?: number | undefined;
  /** `session`: the counts are the agent session's running total; absent means the step's own. */
  readonly scope?: 'step' | 'session' | undefined;
}

/** What the step before, in the same agent session, left behind. */
export type StepUsageBaseline =
  { kind: 'new_session' } | { kind: 'previous'; totals: StepUsageCounts | null };

/** A Run step's Token usage and Estimated cost as storage holds them. */
export interface StepUsageData extends StepUsageCounts {
  readonly model: string;
  /** In millionths of a USD, fixed when the step was stored; `null` for the source `none`. */
  readonly costMicroUsd: number | null;
  readonly costSource: StepCostSource;
  /** The price table's date, exactly for the source `price_table`. */
  readonly pricesAsOf: string | null;
  /** The session's running total after the step, for a CLI that reports it; else `null`. */
  readonly sessionTotals: StepUsageCounts | null;
}

/** The Token usage of one Run step with its cost, decided once when the step is stored. */
export class StepUsage {
  private constructor(private readonly data: StepUsageData) {}

  private static countsOf(source: StepUsageCounts): StepUsageCounts {
    return {
      inputTokens: source.inputTokens,
      outputTokens: source.outputTokens,
      cacheReadTokens: source.cacheReadTokens,
      cacheWriteTokens: source.cacheWriteTokens,
    };
  }

  /**
   * The CLI's own cost wins; else the table's price; else no cost. A running total of the session
   * becomes the step's own figures by the difference from the step before (priced from the table);
   * `null` when that cannot be said: no total before it, or a total that went down.
   */
  static priced(
    reported: StepUsageReported,
    prices: ListPrices,
    baseline: StepUsageBaseline,
  ): StepUsage | null {
    if (reported.scope === 'session') return StepUsage.fromSession(reported, prices, baseline);
    if (reported.reportedCostUsd !== undefined) {
      return new StepUsage({
        model: reported.model,
        ...StepUsage.countsOf(reported),
        costMicroUsd: Math.round(reported.reportedCostUsd * 1_000_000),
        costSource: 'cli',
        pricesAsOf: null,
        sessionTotals: null,
      });
    }
    return StepUsage.fromTable(reported.model, StepUsage.countsOf(reported), prices, null);
  }

  private static fromSession(
    reported: StepUsageReported,
    prices: ListPrices,
    baseline: StepUsageBaseline,
  ): StepUsage | null {
    const total = StepUsage.countsOf(reported);
    if (baseline.kind === 'new_session') {
      return StepUsage.fromTable(reported.model, total, prices, total);
    }
    const before = baseline.totals;
    if (before === null) return null;
    const own = {
      inputTokens: total.inputTokens - before.inputTokens,
      outputTokens: total.outputTokens - before.outputTokens,
      cacheReadTokens: total.cacheReadTokens - before.cacheReadTokens,
      cacheWriteTokens: total.cacheWriteTokens - before.cacheWriteTokens,
    };
    if (Object.values(own).some((count) => count < 0)) return null;
    return StepUsage.fromTable(reported.model, own, prices, total);
  }

  private static fromTable(
    model: string,
    counts: StepUsageCounts,
    prices: ListPrices,
    session: StepUsageCounts | null,
  ): StepUsage {
    const cost = prices.costOf(model, counts);
    return new StepUsage({
      model,
      ...counts,
      costMicroUsd: cost?.microUsd ?? null,
      costSource: cost === null ? 'none' : 'price_table',
      pricesAsOf: cost?.pricesAsOf ?? null,
      sessionTotals: session,
    });
  }

  toData(): StepUsageData {
    return { ...this.data };
  }
}
