/** What the stored Run steps of one Run add up to, as the repository sums them. */
export interface StepUsageTotals {
  readonly steps: number;
  readonly stepsWithFigures: number;
  readonly stepsWithCost: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  readonly costMicroUsd: number;
  /** The newest price table date among the steps priced by a table; `null` for none. */
  readonly pricesAsOf: string | null;
}
