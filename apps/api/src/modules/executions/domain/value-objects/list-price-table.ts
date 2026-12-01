/** What a model costs per million tokens of each kind, in USD. */
export interface ModelListPrice {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

/** The list prices Studio estimates with, changed by pull request, with the date they hold for. */
export interface ListPriceTable {
  /** The day the prices were read from the public price lists (YYYY-MM-DD). */
  readonly asOf: string;
  /** By the exact model id the CLI reports. */
  readonly prices: Readonly<Record<string, ModelListPrice>>;
  /** A model id that has another id's price (exact match only, listed here on purpose). */
  readonly aliases: Readonly<Record<string, string>>;
}

/**
 * Standard tier, prompts within the short-context price, cache writes at the shortest cache
 * duration. A Codex step has no cache writes, so its write price never applies. Models whose price
 * depends on the prompt's length are left out: a step of them shows "no price".
 */
export const LIST_PRICE_TABLE: ListPriceTable = {
  asOf: '2026-12-01',
  prices: {
    'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
    'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
    'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
    'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 },
    'gpt-6.2-astra': { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 },
    'gpt-6.2-sol': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    'gpt-6.1-sol': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    'gpt-6-luna': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  },
  aliases: {},
};
