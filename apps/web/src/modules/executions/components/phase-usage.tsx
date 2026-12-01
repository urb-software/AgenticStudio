import type { RunUsageOutput } from '../../../platform/api';
import { reportedNothing, usageSummary } from './run-usage';

/** The usage of a Phase, part or round as text; `null` is "No figures", never zero. */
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
