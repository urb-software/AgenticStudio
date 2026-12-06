'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type AnswerRunRequest,
  api,
  RUN_EVENTS_PAGE_MAX,
  type BringUpToDateRequest,
  type FollowUpRunRequest,
  type LoadReviewCommentsRequest,
  ApiError,
  type RefreshPullRequestRequest,
  type RunDiffOutput,
  type RunEventOutput,
  type RunListItemOutput,
  type RunOutput,
  type RunsSummaryOutput,
  type RunStepListOutput,
  type StartRunRequest,
} from '../../../platform/api';
import { UNDER_WAY_STATES, WAITING_STATES } from '../components/run-states';

/** How often a moving Run is read again while the page is visible. */
const ACTIVE_POLL_MS = 2_000;
/** How often a Run waiting for the operator is read again: it only moves when they act. */
const WAITING_POLL_MS = 10_000;

/**
 * The poll interval for a set of Runs: fast while any is active (or retrying its delivery),
 * slower while one only waits for the operator, and none once all are finished.
 */
function pollIntervalFor(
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

/** Every cache entry of this module starts with this key, so a start can refresh them all. */
const RUNS_KEY = ['runs'] as const;

const projectRunsKey = (projectId: string, issue?: number) =>
  issue === undefined
    ? (['runs', 'project', projectId] as const)
    : (['runs', 'project', projectId, 'issue', issue] as const);

const allRunsKey = (issue?: number) =>
  issue === undefined ? (['runs', 'all'] as const) : (['runs', 'all', 'issue', issue] as const);

const RUNS_SUMMARY_KEY = ['runs', 'summary'] as const;

const PROJECTS_KEY = ['runs', 'projects'] as const;

const providersKey = (opening: number) => ['runs', 'providers', opening] as const;

const runAgentsKey = (projectId: string, opening: number) =>
  ['runs', 'run-agents', projectId, opening] as const;

/** The agent side's connection and disk figures. */
const AGENT_WORKER_KEY = ['runs', 'agent-worker'] as const;

const runKey = (runId: string) => ['runs', 'run', runId] as const;

const runProjectKey = (projectId: string) => ['runs', 'project-detail', projectId] as const;

/**
 * The project's Runs, from the server only (frontend.md §4). Polled while any of them is
 * active, and only while the tab is visible (TanStack Query pauses intervals in a hidden tab
 * and refetches on focus).
 */
export function useProjectRuns(projectId: string, enabled = true, issue?: number) {
  return useQuery({
    queryKey: projectRunsKey(projectId, issue),
    queryFn: () => api.listProjectRuns(projectId, issue),
    enabled,
    // Changing the filter keeps the rows on screen until the narrowed list arrives.
    placeholderData: keepPreviousData,
    refetchInterval: (query) => pollIntervalFor(query.state.data),
    refetchIntervalInBackground: false,
  });
}

/** Every Run across the projects; with `issue`, only the Runs started from that Issue number. */
export function useAllRuns(issue?: number) {
  return useQuery({
    queryKey: allRunsKey(issue),
    queryFn: () => api.listRuns(issue),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => pollIntervalFor(query.state.data),
    refetchIntervalInBackground: false,
  });
}

/** How often the agent worker's disk figures are read again while the page is visible. */
const AGENT_WORKER_POLL_MS = 30_000;

/**
 * The worker measures at most every ten minutes, so a slow poll is enough; the page works
 * without it (a failed read shows nothing).
 */
export function useAgentWorker() {
  return useQuery({
    queryKey: AGENT_WORKER_KEY,
    queryFn: api.getAgentWorker,
    refetchInterval: AGENT_WORKER_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

/** Two counts instead of every Run, polled like the lists. */
export function useRunsSummary() {
  return useQuery({
    queryKey: RUNS_SUMMARY_KEY,
    queryFn: api.getRunsSummary,
    refetchInterval: (query) => summaryPollInterval(query.state.data),
    refetchIntervalInBackground: false,
  });
}

/**
 * Its own cache entry for the same reason as {@link useRunProject}: the projects module's
 * queries are private to it.
 */
export function useProjectNames() {
  return useQuery({
    queryKey: PROJECTS_KEY,
    queryFn: api.listProjects,
    select: (list) => new Map(list.items.map((project) => [project.id, project.name])),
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

/**
 * A cache entry of its own: the projects module's query is private to it, and importing it here
 * would make a cycle (projects composes this module's Runs section).
 */
export function useRunProject(projectId: string | undefined) {
  return useQuery({
    queryKey: runProjectKey(projectId ?? ''),
    queryFn: () => api.getProject(projectId!),
    enabled: projectId !== undefined,
  });
}

/** How often a worker's answer about Issues is asked for again while it is still being read. */
const ISSUES_POLL_MS = 1_500;

const projectIssuesKey = (projectId: string, query: string, opening: number) =>
  ['runs', 'issues', projectId, opening, query] as const;

const projectIssueKey = (projectId: string, number: number, opening: number) =>
  ['runs', 'issue', projectId, opening, number] as const;

/**
 * The open Issues of the project's repository, read by an agent worker: the first answer is
 * `loading`, and it is asked for again until it is `ready` or `failed`. Each opening of the dialog
 * has its own entries, which are dropped when unused, so no answer outlives its opening.
 */
export function useProjectIssues(
  projectId: string,
  query: string,
  opening: number,
  enabled: boolean,
) {
  return useQuery({
    queryKey: projectIssuesKey(projectId, query, opening),
    queryFn: () => api.listProjectIssues(projectId, query),
    enabled,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: (state) => (state.state.data?.state === 'loading' ? ISSUES_POLL_MS : false),
    refetchIntervalInBackground: false,
  });
}

/** One Issue by number, read and polled like the list; `number` is `null` until one is asked for. */
export function useProjectIssue(
  projectId: string,
  number: number | null,
  opening: number,
  /** Bumped to ask again after a failure. */
  attempt: number,
) {
  return useQuery({
    queryKey: [...projectIssueKey(projectId, number ?? 0, opening), attempt] as const,
    queryFn: () => api.getProjectIssue(projectId, number!),
    enabled: number !== null,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: (state) => (state.state.data?.state === 'loading' ? ISSUES_POLL_MS : false),
    refetchIntervalInBackground: false,
  });
}

/**
 * Asks the agent worker to read the Issues again after a failure: the request carries
 * `refresh=1`, so the failed answer is not shown again. The answer is read by the list query.
 */
export function useReadProjectIssuesAgain(projectId: string) {
  return useMutation({
    mutationFn: (query: string) => api.listProjectIssues(projectId, query, true),
  });
}

/** The same for one Issue by number. */
export function useReadProjectIssueAgain(projectId: string) {
  return useMutation({
    mutationFn: (number: number) => api.getProjectIssue(projectId, number, true),
  });
}

/**
 * Each opening has its own cache entry (`opening` counts them), so it starts with no answer and
 * never shows an earlier opening's; finished entries are dropped (`gcTime: 0`).
 * The server's start check and the agent worker's own check stay authoritative.
 */
export function useProviderAvailability(opening: number, enabled: boolean) {
  return useQuery({
    queryKey: providersKey(opening),
    queryFn: api.listProviders,
    enabled,
    staleTime: Infinity,
    gcTime: 0,
  });
}

/**
 * The agents a Run of the project can start with, the one to offer first and the reason when it
 * is not the project's default. Each opening has its own entry, like the availability, so the
 * dialog never shows an earlier opening's agents; the server's start check stays authoritative.
 */
export function useRunAgents(projectId: string, opening: number, enabled: boolean) {
  return useQuery({
    queryKey: runAgentsKey(projectId, opening),
    queryFn: () => api.listRunAgents(projectId),
    enabled,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

/**
 * The Workflows as listed (the dialog offers the usable ones and says why another is not). Own
 * entry per opening, like the agents; the API judges the Providers again at the start.
 */
export function useRunWorkflows(opening: number, enabled: boolean) {
  return useQuery({
    queryKey: ['runs', 'run-workflows', opening] as const,
    queryFn: api.listWorkflows,
    enabled,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    select: (list) => list.workflows,
  });
}

/** The mutation stays pending until the Run is read (frontend.md §4). */
export function useRetryDelivery(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.retryRunDelivery(runId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
  });
}

/** A 409 reads the Run again at once. */
export function useAnswerRun(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: AnswerRunRequest) => api.answerRun(runId, request),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
    // The Run moved on (answered elsewhere, cancelled): read it at once, not at the next poll.
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

/** A 409 (the Run is no longer at that Checkpoint) reads the Run again at once. */
function useCheckpointAction<Request>(
  runId: string,
  send: (runId: string, request: Request) => Promise<RunOutput>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: Request) => send(runId, request),
    onSuccess: (run) => {
      // The answer is the Run as it now stands: show it without waiting for the next poll.
      queryClient.setQueryData(runKey(runId), run);
      return queryClient.invalidateQueries({ queryKey: RUNS_KEY });
    },
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

export function useContinueRun(runId: string) {
  return useCheckpointAction(runId, api.continueRunFromCheckpoint);
}

export function useStopRun(runId: string) {
  return useCheckpointAction(runId, api.stopRunAtCheckpoint);
}

/** A 409 (the Run cannot take one now) reads the Run again at once, so the page says why. */
export function useFollowUpRun(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: FollowUpRunRequest) => api.followUpRun(runId, request),
    onSuccess: async () => {
      // A sent Follow-up removes the prepared one, and the loaded Review comments it was
      // prepared from.
      queryClient.removeQueries({ queryKey: preparedFollowUpKey(runId) });
      queryClient.removeQueries({ queryKey: reviewCommentsKey(runId) });
      await queryClient.invalidateQueries({ queryKey: RUNS_KEY });
    },
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

/** A 409 (the Run cannot take a Follow-up now) reads the Run again at once, so the page says why. */
export function useBringUpToDateRun(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: BringUpToDateRequest) => api.bringUpToDateRun(runId, request),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

/**
 * `onOpen` (the Run page opening) is limited by the API to once a minute. The 202 answer
 * replaces the cached Run, so the page polls it until an agent worker has reported what it read.
 */
export function useRefreshPullRequest(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request?: RefreshPullRequestRequest) => api.refreshRunPullRequest(runId, request),
    onSuccess: (run: RunOutput) => {
      queryClient.setQueryData(runKey(run.id), run);
    },
  });
}

/**
 * "Close without merging" and its retry of a failed branch deletion. Any answer reads the Run
 * again at once: a refusal (409) means the Run is no longer as the page showed it.
 */
export function useCloseRunPullRequest(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.closeRunPullRequest(runId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

/**
 * "Approve and merge" and its retry of the steps after a merge. Any answer reads the Run again at
 * once: a refusal (409) means the Run is no longer as the page showed it, and the stored approval
 * says what the Git host answered.
 */
export function useMergeRun(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commit: string) => api.mergeRun(runId, commit),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

const reviewCommentsKey = (runId: string) => ['review-comments', runId] as const;

/**
 * Followed every two seconds while a load is under way; otherwise read on open or focus, which
 * never changes what the operator is looking at: the page keys its selection to the load it
 * belongs to.
 */
export function useReviewComments(runId: string, enabled: boolean) {
  return useQuery({
    queryKey: reviewCommentsKey(runId),
    queryFn: () => api.getRunReviewComments(runId),
    enabled,
    refetchInterval: (query) => (query.state.data?.loading ? ACTIVE_POLL_MS : false),
    refetchIntervalInBackground: false,
  });
}

/**
 * "Load review comments": asks the agent worker to read the pull request's comments. The 202
 * answer (the set as it is now, marked as loading) replaces the cached one, so the page follows
 * the load. Nothing is sent to an agent.
 */
export function useLoadReviewComments(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: LoadReviewCommentsRequest) => api.loadRunReviewComments(runId, request),
    onSuccess: (comments) => {
      queryClient.setQueryData(reviewCommentsKey(runId), comments);
    },
    // The Run changed (its pull request is gone): read it at once, so the page says so.
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

const preparedFollowUpKey = (runId: string) => ['prepared-follow-up', runId] as const;

/**
 * "Send failing checks to the agent": asks the agent worker to read the logs of the failed Pull
 * request checks. The 202 answer (the Run, marked as preparing) replaces the cached Run, so the
 * page follows it until the draft is ready. Nothing is sent to an agent.
 */
export function usePrepareFailingChecks(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.prepareRunFailingChecks(runId),
    onSuccess: (run: RunOutput) => {
      queryClient.setQueryData(runKey(run.id), run);
    },
    // The Run changed (its checks passed meanwhile): read it at once, so the page says so.
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

/**
 * The Follow-up prepared from the failing checks, for the operator's review; only while the Run
 * says one is ready. Read once per preparation, never refetched under the operator's edits.
 */
export function usePreparedFollowUp(runId: string, enabled: boolean) {
  return useQuery({
    queryKey: preparedFollowUpKey(runId),
    queryFn: () => api.getRunPreparedFollowUp(runId),
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** Discards the prepared Follow-up without sending it; the Run is read again. */
export function useDiscardPreparedFollowUp(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.discardRunPreparedFollowUp(runId),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: preparedFollowUpKey(runId) });
      await queryClient.invalidateQueries({ queryKey: runKey(runId) });
    },
  });
}

/** A 409 (resumed elsewhere) reads the Run again at once. */
export function useResumeRun(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.resumeRun(runId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
    onError: async (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        await queryClient.invalidateQueries({ queryKey: runKey(runId) });
      }
    },
  });
}

/**
 * Starts a Run. The answer is the new Run's id, which the caller opens; the Run itself is read by
 * its page, and every Run list of this module is read again.
 */
export function useStartRun(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: StartRunRequest) => api.startRun(projectId, request),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
  });
}

/**
 * Cancels a Run. The answer says whether it was cancelled at once or a cancel was requested that
 * the agent worker still has to confirm; the Run page shows either from the Run it reads. The Run
 * and every Run list are read again, and the mutation stays pending until the Run is read.
 */
export function useCancelRun(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.cancelRun(runId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: RUNS_KEY }),
    // A refusal (e.g. the Run finished meanwhile) also means the page's Run is out of date.
    onError: () => queryClient.invalidateQueries({ queryKey: runKey(runId) }),
  });
}

const runStepsKey = (runId: string) => ['runs', 'steps', runId] as const;

const stepsByIndex = (list: RunStepListOutput) =>
  new Map(list.steps.map((step) => [step.index, step]));

export function useRunSteps(runId: string) {
  return useQuery({
    queryKey: runStepsKey(runId),
    queryFn: () => api.listRunSteps(runId),
    select: stepsByIndex,
  });
}

/** Reads the Run again, e.g. when the live log shows a step has finished. */
export function useRefreshRun(runId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: runKey(runId) });
}

/**
 * The stored log of one finished Run step, read once with `step=` and kept: it never changes
 * again. A step that is working is read from the page's live log instead (`enabled` false).
 */
export function useRunStepLog(runId: string, step: number, enabled: boolean) {
  return useQuery({
    queryKey: ['runs', 'step-log', runId, step] as const,
    queryFn: async () => {
      const events: RunEventOutput[] = [];
      for (;;) {
        const page = await api.listRunEvents(
          runId,
          events.at(-1)?.seq ?? 0,
          RUN_EVENTS_PAGE_MAX,
          step,
        );
        events.push(...page.events);
        if (page.next === undefined) return events;
      }
    },
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}

/** Reads the step results again, e.g. when the live log shows a step has finished. */
export function useRefreshRunSteps(runId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: runStepsKey(runId) });
}

/** A Run's diff of one scope, and one file of it. */
const runDiffKey = (runId: string, scope: RunDiffOutput['scope']) =>
  ['runs', 'diff', runId, scope] as const;
const runDiffFileKey = (runId: string, scope: RunDiffOutput['scope'], path: string) =>
  ['runs', 'diff', runId, scope, 'file', path] as const;

/**
 * A Run's diff: read while the Changes tab shows it, and again while the Run is active (a new
 * result replaces it), like the Run itself. A 404 means no result yet (the client never retries
 * a 4xx).
 */
export function useRunDiff(run: RunOutput, scope: RunDiffOutput['scope']) {
  return useQuery({
    queryKey: runDiffKey(run.id, scope),
    queryFn: () => api.getRunDiff(run.id, scope),
    refetchInterval: pollIntervalFor([run]),
    refetchIntervalInBackground: false,
  });
}

/** Where a changed file's patch is read from: a Run's reported diff, or Studio's merge review. */
export type PatchSource =
  | { kind: 'diff'; runId: string; scope: RunDiffOutput['scope'] }
  | { kind: 'merge-review'; runId: string; runCommit?: string };

const mergeReviewKey = (runId: string) => ['runs', 'merge-review', runId] as const;
const mergeReviewFileKey = (runId: string, runCommit: string | undefined, path: string) =>
  ['runs', 'merge-review', runId, 'file', runCommit ?? '', path] as const;

/**
 * One file's patch from either source, loaded only once the file is expanded (`enabled`), so a
 * large diff loads per file.
 */
export function useFilePatch(source: PatchSource, path: string, enabled: boolean) {
  return useQuery<{ patch?: string }>({
    queryKey:
      source.kind === 'diff'
        ? runDiffFileKey(source.runId, source.scope, path)
        : mergeReviewFileKey(source.runId, source.runCommit, path),
    queryFn: () =>
      source.kind === 'diff'
        ? api.getRunDiffFile(source.runId, source.scope, path)
        : api.getRunMergeReviewFile(source.runId, path),
    enabled,
  });
}

/**
 * The merge review Studio computed for a Run. Read again at the active rate while it is being
 * prepared, and with the Run while the Run is active (its branch may move).
 */
export function useMergeReview(run: RunOutput) {
  return useQuery({
    queryKey: mergeReviewKey(run.id),
    queryFn: () => api.getRunMergeReview(run.id),
    refetchInterval: (query) =>
      query.state.data?.state === 'preparing' ? ACTIVE_POLL_MS : pollIntervalFor([run]),
    refetchIntervalInBackground: false,
  });
}

/** A refusal (409) reads the review again at once: it may be in progress already. */
export function useRequestMergeReview(runId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.requestRunMergeReview(runId),
    onSettled: () => queryClient.invalidateQueries({ queryKey: mergeReviewKey(runId) }),
  });
}

/** Reads the open files of a Run's diff again, e.g. after the diff itself changed. */
export function useRefreshRunDiffFiles(runId: string, scope: RunDiffOutput['scope']) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [...runDiffKey(runId, scope), 'file'] });
}
