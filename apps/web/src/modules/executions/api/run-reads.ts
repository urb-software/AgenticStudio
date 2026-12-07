'use client';

import { useQuery } from '@tanstack/react-query';
import { api, type RunListItemOutput, type RunsSummaryOutput } from '../../../platform/api';
import { UNDER_WAY_STATES, WAITING_STATES } from '../components/run-states';

// The reads the Studio shell needs (the Run indicator and the breadcrumb). Kept apart from
// `runs-queries.ts` so the shell's entry point does not reach every mutation of the module.

/** How often a moving Run is read again while the page is visible. */
export const ACTIVE_POLL_MS = 2_000;
/** How often a Run waiting for the operator is read again: it only moves when they act. */
const WAITING_POLL_MS = 10_000;

/**
 * The poll interval for a set of Runs: fast while any is active (or retrying its delivery),
 * slower while one only waits for the operator, and none once all are finished.
 */
export function pollIntervalFor(
  runs: readonly RunListItemOutput[] | undefined,
  /** Also follow a pull request refresh under way (the Run page only). */
  followRefresh = false,
): number | false {
  if (!runs) return false;
  // A requested delivery retry moves on without the operator too. A pull request refresh an
  // agent worker is carrying out moves on by itself too; only the Run page follows it (a list
  // cannot tell a refresh no worker will answer).
  if (
    runs.some(
      (run) =>
        UNDER_WAY_STATES.includes(run.state) ||
        run.deliveryRetryRequested ||
        (followRefresh &&
          (run.pullRequest?.refreshing ||
            run.pullRequest?.failingChecksPreparation?.state === 'preparing')),
    )
  ) {
    return ACTIVE_POLL_MS;
  }
  if (runs.some((run) => WAITING_STATES.includes(run.state))) return WAITING_POLL_MS;
  return false;
}

/** The same rule for the summary's counts. */
function summaryPollInterval(summary: RunsSummaryOutput | undefined): number | false {
  if (!summary) return false;
  if (summary.running > 0) return ACTIVE_POLL_MS;
  return summary.waiting > 0 ? WAITING_POLL_MS : false;
}

export const runKey = (runId: string) => ['runs', 'run', runId] as const;
export const RUNS_SUMMARY_KEY = ['runs', 'summary'] as const;

/** Two counts instead of every Run, polled like the lists. */
export function useRunsSummary() {
  return useQuery({
    queryKey: RUNS_SUMMARY_KEY,
    queryFn: api.getRunsSummary,
    refetchInterval: (query) => summaryPollInterval(query.state.data),
    refetchIntervalInBackground: false,
  });
}

/** One Run; polled while it is active and the tab is visible, never once it is finished. */
export function useRun(runId: string) {
  return useQuery({
    queryKey: runKey(runId),
    queryFn: () => api.getRun(runId),
    refetchInterval: (query) => pollIntervalFor(query.state.data && [query.state.data], true),
    refetchIntervalInBackground: false,
  });
}
