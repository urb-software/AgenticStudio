'use client';

import type { RunOutput } from '../../../../platform/api';
import { hasWorkingStep } from '../../components/run-steps-model';
import { useNow } from '../../components/use-now';
import { summaryFacts } from './run-summary-model';

/**
 * Where the Run is, what it used and whether work was sent back, in one line that wraps on a
 * narrow screen. Words only: a figure the answer cannot give says why.
 */
export function RunSummaryBar({ run }: { run: RunOutput }) {
  const now = useNow(hasWorkingStep(run));
  return (
    <section
      aria-label="Summary"
      data-slot="run-summary"
      className="rounded-lg border border-border bg-surface px-4 py-3"
    >
      <dl className="m-0 flex flex-wrap items-baseline gap-x-6 gap-y-2">
        {summaryFacts(run, now).map((fact) => (
          <div key={fact.term} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-caption font-medium text-text-dim">
              {fact.term}
              {fact.hint ? <span className="block font-normal">{fact.hint}</span> : null}
            </dt>
            <dd className="m-0 min-w-0 text-body break-words tabular-nums">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
