import { type ListPrices, type TokenCounts } from './list-prices.js';

/** Where a Run step's cost came from: the CLI's own figure, the price table, or nowhere. */
export type StepCostSource = 'cli' | 'price_table' | 'none';

/** What the worker reported for a Run step, already checked against the worker protocol. */
export interface ReportedStepUsage extends TokenCounts {
  readonly model: string;
  readonly reportedCostUsd?: number | undefined;
}

/** A Run step's Token usage and Estimated cost as storage holds them. */
export interface StepUsageData extends TokenCounts {
  readonly model: string;
  /** In millionths of a USD, fixed when the step was stored; `null` for the source `none`. */
  readonly costMicroUsd: number | null;
  readonly costSource: StepCostSource;
  /** The price table's date, exactly for the source `price_table`. */
  readonly pricesAsOf: string | null;
}

/** The Token usage of one Run step with its cost, decided once when the step is stored. */
export class StepUsage {
  private constructor(private readonly data: StepUsageData) {}

  /** The CLI's own cost wins; else the table's price; else no cost. */
  static priced(reported: ReportedStepUsage, prices: ListPrices): StepUsage {
    const { reportedCostUsd, ...counts } = reported;
    if (reportedCostUsd !== undefined) {
      return new StepUsage({
        ...counts,
        costMicroUsd: Math.round(reportedCostUsd * 1_000_000),
        costSource: 'cli',
        pricesAsOf: null,
      });
    }
    const cost = prices.costOf(reported.model, reported);
    return new StepUsage({
      ...counts,
      costMicroUsd: cost?.microUsd ?? null,
      costSource: cost === null ? 'none' : 'price_table',
      pricesAsOf: cost?.pricesAsOf ?? null,
    });
  }

  toData(): StepUsageData {
    return { ...this.data };
  }
}
