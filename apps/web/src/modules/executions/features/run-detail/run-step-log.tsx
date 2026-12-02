'use client';

import { RefreshCwIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Banner } from '@/shared/components/banner';
import { LogViewer } from '@/shared/components/log-viewer';
import { Button } from '@/shared/ui/button';
import type { RunMessageOutput, RunOutput, RunStepOutput } from '../../../../platform/api';
import { useRunStepLog, useRunSteps } from '../../api/runs-queries';
import { LogRowBuilder } from '../run-log/log-rows';
import { useRunLogSource } from '../run-log/run-log-source';
import type { RunStepFacts } from '../../components/run-steps-model';

const NO_STEPS: ReadonlyMap<number, RunStepOutput> = new Map();
const NO_MESSAGES: readonly RunMessageOutput[] = [];

/**
 * The log of one Run step, inside its timeline entry: the same rows as the Log tab. A finished
 * step is read once with `step=`; a working one is cut from the page's one live log.
 */
export function RunStepLog({ run, step }: { run: RunOutput; step: RunStepFacts }) {
  const source = useRunLogSource();
  const working = step.outcome === 'working';
  const stored = useRunStepLog(run.id, step.index, !working);
  const { data: results } = useRunSteps(run.id);
  const live = useMemo(
    () => source.events.filter((event) => event.stepIndex === step.index),
    // `source.events` grows in place; `version` says it did.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source.events, source.version, step.index],
  );
  // A step that just finished shows what the live log has until its own read arrives.
  const events = working ? live : (stored.data ?? live);
  const [builder] = useState(() => new LogRowBuilder());
  const rows = useMemo(
    () => builder.build(events, results ?? NO_STEPS, run.messages ?? NO_MESSAGES, null),
    [builder, events, results, run.messages],
  );
  const loading = !working && stored.isPending;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {stored.isError && !working ? (
        <Banner
          tone="danger"
          title="Couldn’t load this step’s log."
          action={
            <Button size="sm" icon={RefreshCwIcon} onClick={() => void stored.refetch()}>
              Retry
            </Button>
          }
        >
          <span className="font-mono text-small">GET /api/runs/{'{runId}'}/events?step=</span>
        </Banner>
      ) : null}
      <LogViewer
        rows={rows}
        label={`Log of Run step ${step.index}`}
        streaming={working && (source.status === 'live' || source.status === 'connecting')}
        reconnecting={working && source.status === 'reconnecting'}
        emptyText={
          stored.isError && !working
            ? undefined
            : loading
              ? 'Loading the log…'
              : 'This step has no log lines.'
        }
      />
    </div>
  );
}
