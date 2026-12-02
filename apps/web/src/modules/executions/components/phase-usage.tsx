import type { RunUsageOutput } from '../../../platform/api';
import { inlineCost, reportedNothing, usageSummary } from './run-usage-model';

/** The usage of a Phase, part or round as text; `null` is "No figures", never zero. */
export function PhaseUsageLine({
  usage,
  recorded,
  testId,
  figure = 'tokens-and-cost',
}: {
  usage: RunUsageOutput | null;
  recorded: boolean;
  testId?: string;
  /** `cost` is only the Estimated cost, for a collapsed line; the states are the same. */
  figure?: 'tokens-and-cost' | 'cost';
}) {
  const text = figure === 'cost' ? inlineCost : usageSummary;
  return (
    <span data-slot="phase-usage" data-testid={testId}>
      {usage === null
        ? recorded
          ? 'No figures'
          : 'Tokens not recorded'
        : reportedNothing(usage)
          ? 'No figures reported (incomplete)'
          : text(usage)}
    </span>
  );
}
