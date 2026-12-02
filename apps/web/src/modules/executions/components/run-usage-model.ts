import type { RunUsageOutput } from '../../../platform/api';

/** Text only: an inexact figure is never shown as exact ("incomplete", "no price", "not recorded"). */

export const COUNT = new Intl.NumberFormat('en-US');

/** The estimate in USD; a small one keeps enough digits to be non-zero. */
export function usd(value: number): string {
  return `$${value >= 1 ? value.toFixed(2) : value.toFixed(4)}`;
}

export function totalTokens(usage: RunUsageOutput): number {
  return usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
}

/** Recorded, but no Run step has reported yet. */
export function isEmpty(usage: RunUsageOutput): boolean {
  return usage.complete && totalTokens(usage) === 0;
}

/** The cost in a list row: an estimate, or why there is none. */
export function inlineCost(usage: RunUsageOutput): string {
  if (usage.estimatedCostUsd === null) return usage.complete ? 'no price' : 'cost incomplete';
  const cost = `est. ${usd(usage.estimatedCostUsd)}`;
  if (usage.costComplete) return cost;
  return usage.complete ? `${cost} (incomplete: a step has no price)` : `${cost} (incomplete)`;
}

/** The tokens and the cost as one text, with "(incomplete)" where a figure is a lower bound. */
export function usageSummary(usage: RunUsageOutput): string {
  return `${COUNT.format(totalTokens(usage))} tokens${usage.complete ? '' : ' (incomplete)'} · ${inlineCost(usage)}`;
}

/** Every Run step of the usage ended without figures: it says so rather than "0 tokens". */
export function reportedNothing(usage: RunUsageOutput): boolean {
  return !usage.complete && totalTokens(usage) === 0 && usage.estimatedCostUsd === null;
}

/** The total tokens and the Estimated cost as two figures, each in the words of its state. */
export function usageFigures(usage: RunUsageOutput | null): { tokens: string; cost: string } {
  if (usage === null) return { tokens: 'not recorded', cost: 'not recorded' };
  if (isEmpty(usage)) return { tokens: 'none yet', cost: 'none yet' };
  if (reportedNothing(usage)) {
    return { tokens: 'no figures reported (incomplete)', cost: inlineCost(usage) };
  }
  return {
    tokens: `${COUNT.format(totalTokens(usage))} tokens${usage.complete ? '' : ' (incomplete)'}`,
    cost: inlineCost(usage),
  };
}
