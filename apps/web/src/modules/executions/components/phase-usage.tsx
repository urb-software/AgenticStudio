import type { RunUsageOutput } from '../../../platform/api';
import { reportedNothing, usageSummary } from './run-usage';

/**
 * The Token usage and Estimated cost of a Phase, a part or a round, as text. `null` is "no figures"
 * (the Phase did not take a Run step), never zero; a Run that never recorded usage says so.
 */
export function PhaseUsageLine({
  usage,
  recorded,
  testId,
}: {
  usage: RunUsageOutput | null;
  recorded: boolean;
  testId?: string;
}) {
  return (
    <span data-slot="phase-usage" data-testid={testId}>
      {usage === null
        ? recorded
          ? 'No figures'
          : 'Tokens not recorded'
        : reportedNothing(usage)
          ? 'No figures reported (incomplete)'
          : usageSummary(usage)}
    </span>
  );
}
