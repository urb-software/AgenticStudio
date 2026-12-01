/** What a model costs per million tokens of each kind, in USD. */
export interface ListPricesModel {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

/** The list prices Studio estimates with, changed by pull request, with the date they hold for. */
export interface ListPricesTable {
  /** The day the prices were read from the public price lists (YYYY-MM-DD). */
  readonly asOf: string;
  /** By the exact model id the CLI reports. */
  readonly prices: Readonly<Record<string, ListPricesModel>>;
  /** A model id that has another id's price (exact match only, listed here on purpose). */
  readonly aliases: Readonly<Record<string, string>>;
}

/** The token counts of one Run step. */
export interface ListPricesTokens {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

/** What a step costs at list price, in millionths of a USD, and the date of the prices used. */
export interface ListPricesCost {
  readonly microUsd: number;
  readonly pricesAsOf: string;
}

/**
 * Standard tier, prompts within the short-context price, cache writes at the shortest cache
 * duration. A Codex step has no cache writes, so its write price never applies. Models whose price
 * depends on the prompt's length are left out: a step of them shows "no price".
 */
const CURRENT_TABLE: ListPricesTable = {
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

/** Prices a Run step's tokens from a table; a model the table does not name is never guessed. */
export class ListPrices {
  private constructor(private readonly table: ListPricesTable) {}

  static current(): ListPrices {
    return new ListPrices(CURRENT_TABLE);
  }

  static of(table: ListPricesTable): ListPrices {
    return new ListPrices(table);
  }

  get asOf(): string {
    return this.table.asOf;
  }

  /** `null` when the model has no price in the table (exact id or listed alias only). */
  costOf(model: string, tokens: ListPricesTokens): ListPricesCost | null {
    const id = Object.hasOwn(this.table.aliases, model) ? this.table.aliases[model]! : model;
    if (!Object.hasOwn(this.table.prices, id)) return null;
    const price = this.table.prices[id]!;
    // A price per million tokens is the cost of one token in millionths of a USD.
    const micro =
      tokens.inputTokens * price.input +
      tokens.outputTokens * price.output +
      tokens.cacheReadTokens * price.cacheRead +
      tokens.cacheWriteTokens * price.cacheWrite;
    return { microUsd: Math.round(micro), pricesAsOf: this.table.asOf };
  }
}
