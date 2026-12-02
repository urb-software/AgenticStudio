import type { RunUsageOutput } from '../../../platform/api';
import { inlineCost, reportedNothing, usageSummary } from './run-usage';

/** The usage of a Phase, part or round as text; `null` is "No figures", never zero. */
export function PhaseUsageLine({
  usage,
  recorded,
  testId,
  cost = false,
}: {
  usage: RunUsageOutput | null;
  recorded: boolean;
  testId?: string;
  /** Only the Estimated cost, for a collapsed line; the states are the same. */
  cost?: boolean;
}) {
  return (
    <span data-slot="phase-usage" data-testid={testId}>
      {usage === null
        ? recorded
          ? 'No figures'
          : 'Tokens not recorded'
        : reportedNothing(usage)
          ? 'No figures reported (incomplete)'
          : cost
            ? inlineCost(usage)
            : usageSummary(usage)}
    </span>
  );
}
