import type { ReactNode } from 'react';
import type { RunUsageOutput } from '../../../platform/api';
import { COUNT, isEmpty, totalTokens, usageSummary, usd } from './run-usage-model';

/** One line for a Runs list: total tokens and the Estimated cost. */
export function RunUsageInline({ usage }: { usage: RunUsageOutput | null }) {
  if (usage === null) return <span data-slot="run-usage">Tokens not recorded</span>;
  if (isEmpty(usage)) return <span data-slot="run-usage">No tokens yet</span>;
  return <span data-slot="run-usage">{usageSummary(usage)}</span>;
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption font-medium text-text-dim">{term}</dt>
      <dd className="m-0 min-w-0 text-body">{children}</dd>
    </div>
  );
}

function Split({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-text-muted">{label}</dt>
      <dd className="m-0 font-mono text-code tabular-nums">{COUNT.format(value)}</dd>
    </div>
  );
}

function costNote(usage: RunUsageOutput): string | null {
  if (usage.estimatedCostUsd === null) return null;
  if (usage.pricesAsOf === null) return 'Estimate, as reported by the CLI';
  return `Estimate at list price, prices of ${usage.pricesAsOf}`;
}

/** The two facts of the Run page's Details: the tokens split into four kinds, and the cost. */
export function RunUsageFacts({ usage }: { usage: RunUsageOutput | null }) {
  if (usage === null) {
    return (
      <>
        <Fact term="Tokens">
          <span className="text-text-dim">Not recorded</span>
        </Fact>
        <Fact term="Estimated cost">
          <span className="text-text-dim">Not recorded</span>
        </Fact>
      </>
    );
  }
  if (isEmpty(usage)) {
    return (
      <>
        <Fact term="Tokens">
          <span className="text-text-dim">None yet</span>
        </Fact>
        <Fact term="Estimated cost">
          <span className="text-text-dim">None yet</span>
        </Fact>
      </>
    );
  }
  const note = costNote(usage);
  return (
    <>
      <Fact term="Tokens">
        <dl className="m-0 flex flex-col gap-0.5">
          <Split label="Input" value={usage.inputTokens} />
          <Split label="Output" value={usage.outputTokens} />
          <Split label="Cache read" value={usage.cacheReadTokens} />
          <Split label="Cache write" value={usage.cacheWriteTokens} />
          <Split label="Total" value={totalTokens(usage)} />
        </dl>
        {usage.complete ? null : (
          <span className="block text-small text-run-awaiting">
            Incomplete: at least one Run step ended with no figures, so these are at least the
            tokens used.
          </span>
        )}
      </Fact>
      <Fact term="Estimated cost">
        {usage.estimatedCostUsd === null ? (
          <span>
            {usage.complete ? 'No price' : 'Incomplete'}
            <span className="block text-small text-text-muted">
              {usage.complete
                ? 'The model of a Run step has no price in the price table.'
                : 'No Run step has a cost, and at least one ended with no figures.'}
            </span>
          </span>
        ) : (
          <span>
            <span className="font-mono text-code tabular-nums">{usd(usage.estimatedCostUsd)}</span>
            <span className="block text-small text-text-muted">{note}</span>
            {usage.costComplete ? null : (
              <span className="block text-small text-run-awaiting">
                Incomplete:{' '}
                {usage.complete ? 'a Run step has no price' : 'a Run step ended with no figures'},
                so the cost is at least this much.
              </span>
            )}
          </span>
        )}
      </Fact>
    </>
  );
}
