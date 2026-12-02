import type { ReactNode } from 'react';
import type { RunUsageOutput } from '../../../platform/api';

/** Text only: an inexact figure is never shown as exact ("incomplete", "no price", "not recorded"). */

const COUNT = new Intl.NumberFormat('en-US');

/** The estimate in USD; a small one keeps enough digits to be non-zero. */
function usd(value: number): string {
  return `$${value >= 1 ? value.toFixed(2) : value.toFixed(4)}`;
}

function totalTokens(usage: RunUsageOutput): number {
  return usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
}

/** Recorded, but no Run step has reported yet. */
function isEmpty(usage: RunUsageOutput): boolean {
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

/** One line for a Runs list: total tokens and the Estimated cost. */
export function RunUsageInline({ usage }: { usage: RunUsageOutput | null }) {
  if (usage === null) return <span data-slot="run-usage">Tokens not recorded</span>;
  if (isEmpty(usage)) return <span data-slot="run-usage">No tokens yet</span>;
  return <span data-slot="run-usage">{usageSummary(usage)}</span>;
}

/** Every Run step of the usage ended without figures: it says so rather than "0 tokens". */
export function reportedNothing(usage: RunUsageOutput): boolean {
  return !usage.complete && totalTokens(usage) === 0 && usage.estimatedCostUsd === null;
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
