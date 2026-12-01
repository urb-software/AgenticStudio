import { LIST_PRICE_TABLE, type ListPriceTable } from './list-price-table.js';

/** The token counts of one Run step. */
export interface TokenCounts {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

/** What a step costs at list price, in millionths of a USD, and the date of the prices used. */
export interface ListCost {
  readonly microUsd: number;
  readonly pricesAsOf: string;
}

/** Prices a Run step's tokens from a table; a model the table does not name is never guessed. */
export class ListPrices {
  private constructor(private readonly table: ListPriceTable) {}

  static current(): ListPrices {
    return new ListPrices(LIST_PRICE_TABLE);
  }

  static of(table: ListPriceTable): ListPrices {
    return new ListPrices(table);
  }

  get asOf(): string {
    return this.table.asOf;
  }

  /** `null` when the model has no price in the table (exact id or listed alias only). */
  costOf(model: string, tokens: TokenCounts): ListCost | null {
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
