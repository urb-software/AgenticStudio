'use client';

import { createContext, type ReactNode, use } from 'react';
import { useRefreshRun, useRefreshRunSteps } from '../../api/runs-queries';
import { type RunLog, useRunLog } from './use-run-log';

const Source = createContext<RunLog | null>(null);

/**
 * The page's one live read of the Run's log: the Log tab and an opened Run step in the timeline
 * both read from it, so the Run never has two streams.
 */
export function RunLogSource({
  runId,
  generation,
  live,
  children,
}: {
  runId: string;
  generation: number;
  live: boolean;
  children: ReactNode;
}) {
  const refreshSteps = useRefreshRunSteps(runId);
  const refreshRun = useRefreshRun(runId);
  const log = useRunLog(runId, live, generation, {
    onResultsMayChange: () => {
      void refreshSteps();
      void refreshRun();
    },
  });
  return <Source value={log}>{children}</Source>;
}

export function useRunLogSource(): RunLog {
  const log = use(Source);
  if (log === null) throw new Error('useRunLogSource needs a RunLogSource above it.');
  return log;
}
