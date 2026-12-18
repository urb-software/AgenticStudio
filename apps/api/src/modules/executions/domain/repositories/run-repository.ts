import type { Provider } from '../value-objects/provider.js';
import type { PullRequestState } from '../value-objects/pull-request-state.js';
import type { ResumeFacts } from '../entities/run-resume-facts.js';
import type { Run } from '../entities/run.js';
import type { RunFailure } from '../value-objects/run-failure.js';
import type { RunState } from '../value-objects/run-state.js';
import type { RunStepKind } from '../value-objects/run-step-kind.js';
import type { RunStepResultOutcome } from '../value-objects/run-step-result-outcome.js';

export {
  RunNotHeldError,
  StepLimitReachedError,
  StepOutOfOrderError,
} from '../errors/run-errors.js';

export const RUN_REPOSITORY = Symbol('RUN_REPOSITORY');

export interface RunStateView {
  runId: string;
  projectId: string;
  provider: Provider;
  /** Internal: only the agent worker is told. */
  sessionRef: string | null;
  state: RunState;
  /** Set exactly in a final state. */
  finishedAt: Date | null;
  hasPullRequest: boolean;
  pullRequestState: PullRequestState | null;
  pullRequestEndedAt: Date | null;
  lastActivityAt: Date;
}

/** A final Run without a pull request, whose Working copy the per-Project limit counts. */
export interface LimitedRunView {
  runId: string;
  projectId: string;
  finishedAt: Date;
}

/** What narrows a list of Runs. */
export interface RunListFilter {
  /** Only the Runs started from the Issue of this number (the number Studio recorded). */
  issueNumber?: number;
  /**
   * Only the Runs of these Projects, decided in the query itself; an empty list matches no Run.
   * Left out, every Project.
   */
  projectIds?: readonly string[];
}

export interface RunsSummary {
  running: number;
  waiting: number;
}

/** A step as the step list shows it; `reportedAt` is when the store recorded it. */
export interface RunStepView {
  index: number;
  kind: RunStepKind;
  result: unknown;
  reportedAt: Date;
}

/** Where a stored Run step belongs, as the Run step list of a Run needs it. */
export interface StepPlacement {
  index: number;
  /** The position of the Phase the step was taken in. */
  position: number;
  /** `null` for a step stored before parts and rounds were recorded. */
  part: number | null;
  round: number | null;
  /** The outcome of the stored result; `null` when it is not one of these. */
  reported: RunStepResultOutcome | null;
}

/** What the stored Run steps of one Run add up to. */
export interface StepUsageTotals {
  steps: number;
  stepsWithFigures: number;
  stepsWithCost: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costMicroUsd: number;
  /** The newest price table date among the steps priced by a table; `null` for none. */
  pricesAsOf: string | null;
}

/** What the stored Run steps of one Phase, in one part and one round, add up to. */
export interface UsageCell extends StepUsageTotals {
  /** The Phase's position. */
  position: number;
  /** `null` for a step stored before parts and rounds were recorded. */
  part: number | null;
  round: number | null;
  /** The Run-wide index of the first Run step in the cell. */
  firstStep: number;
}

/** The session total the latest step of a Run's current Phase left behind. */
export interface PreviousSessionTotals {
  /** Whether the Phase has a stored step. */
  found: boolean;
  /** `null` when that step has no session total (it reported none, or no figures). */
  totals: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  } | null;
}

export interface RunRepository {
  add(run: Run): Promise<Run>;

  /**
   * What the stored Run steps of each Run add up to, in one query for all the ids. A Run without
   * a stored step is left out of the map.
   */
  usageTotals(runIds: readonly string[]): Promise<Map<string, StepUsageTotals>>;

  /**
   * What the stored Run steps of one Run add up to per Phase, part and round, in one query. A cell
   * exists only where a Run step does.
   */
  usageCells(runId: string): Promise<UsageCell[]>;

  /** What each stored Run step of one Run used, by step number, in one query. */
  usageByStep(runId: string): Promise<Map<number, StepUsageTotals>>;

  /** For a step that resumes the session of the Run's current Phase: what the step before left. */
  previousSessionTotals(runId: string): Promise<PreviousSessionTotals>;

  findById(id: string): Promise<Run | null>;

  exists(id: string): Promise<boolean>;

  /** The Project the Run belongs to, without loading the Run; `null` for no such Run. */
  findProjectId(id: string): Promise<string | null>;

  /** The highest step number the Run may take, without loading the Run; `null` for no such Run. */
  findStepBudget(id: string): Promise<number | null>;

  /**
   * Only for a caller that holds the Run's row lock, so what it decided from the Run holds until
   * the save.
   */
  save(run: Run): Promise<void>;

  /**
   * One transaction: loads the Run `FOR UPDATE`, calls `mutate`, saves what it changed. `null` when
   * no Run has this id. `mutate` does no I/O; what it throws rolls back and reaches the caller.
   */
  change(runId: string, mutate: (run: Run) => void): Promise<Run | null>;

  /**
   * {@link change} serialized with claims (it takes the lock a claim takes first), so the facts
   * `mutate` gets hold until the save. The partial unique index refusing it is `RunSlotTakenError`.
   */
  changeSerializedWithClaims(
    runId: string,
    mutate: (run: Run, facts: ResumeFacts) => void,
  ): Promise<Run | null>;

  /**
   * Newest first (creation time, then id). `messages` is empty: `findById` reads it. With
   * `issueNumber`, only the Runs that were started from the Issue of that number.
   */
  listNewestFirst(filter?: RunListFilter): Promise<Run[]>;

  listByProjectNewestFirst(projectId: string, filter?: RunListFilter): Promise<Run[]>;

  summarize(): Promise<RunsSummary>;

  /**
   * Hands the oldest eligible Run to `workerId`; a delivery retry or a resumable Run goes only to
   * the worker that last claimed it. Serialized against concurrent claims. `null`
   * when none is eligible. Runs of `excludeProjectId` are never handed out.
   */
  claimNext(workerId: string, now: Date, excludeProjectId?: string | null): Promise<Run | null>;

  listWaiting(): Promise<Run[]>;

  /**
   * At most once per lease period, stored, so an API that keeps restarting cannot keep a dead
   * worker's Run alive. `null` when a renewal happened less than `leaseSeconds` ago.
   */
  renewClaimsOncePerLease(now: Date, leaseSeconds: number): Promise<number | null>;

  /** Backstop for the step time limit: its `stepMinutes` plus `graceMinutes`. Returns how many. */
  timeOutOverdueSteps(now: Date, graceMinutes: number): Promise<number>;

  listPendingDeliveryRetries(): Promise<{ runId: string; startedBy: string | null }[]>;

  listPendingResumes(): Promise<{ runId: string; startedBy: string | null }[]>;

  /** Ids must be valid UUIDs; ids that name no Run are left out. */
  findStates(ids: readonly string[]): Promise<RunStateView[]>;

  /**
   * Only final Runs without a pull request and without a removed Working copy: what the per-Project
   * limit counts.
   */
  findLimitedRuns(projectIds: readonly string[]): Promise<LimitedRunView[]>;

  /** The steps of a Run in report order. */
  listSteps(runId: string): Promise<RunStepView[]>;

  /** Where each stored step of a Run belongs, in report order, in one query. */
  listStepPlacements(runId: string): Promise<StepPlacement[]>;

  /**
   * Runs whose pull request state is `draft`, `open` or unknown and whose last state lookup was
   * requested before `attemptedBefore` (counted from the attempt, not the last success), oldest
   * attempt first.
   */
  listDueForDailyRefresh(attemptedBefore: Date, limit: number): Promise<string[]>;

  /**
   * A `failed` Run held for a delivery retry keeps `failed` with
   * `deliveryFailure`. Returns how many.
   */
  failStaleClaims(
    staleBefore: Date,
    failure: RunFailure,
    deliveryFailure: RunFailure,
    now: Date,
  ): Promise<number>;

  /** `null` when none, or already deleted. */
  findEnvironmentFileSecret(runId: string): Promise<string | null>;

  /**
   * Excludes a `failed` Run with `delivery_failed` that finished at or after
   * `retryableFinishedBefore` or retries.
   */
  listReleasableEnvironmentFileSecrets(
    retryableFinishedBefore: Date,
  ): Promise<{ runId: string; secretRef: string }[]>;

  /** Only if the reference is still `secretRef`. */
  clearEnvironmentFileSecret(runId: string, secretRef: string): Promise<void>;

  /** Every reference any Run holds; the orphan sweep keeps exactly these. */
  listEnvironmentFileSecretRefs(): Promise<string[]>;

  /** The reference to the Run's snapshot of its servers' tokens; `null` when none or deleted. */
  findMcpTokensSecret(runId: string): Promise<string | null>;

  /** Released under the same rule as {@link listReleasableEnvironmentFileSecrets}. */
  listReleasableMcpTokenSecrets(
    retryableFinishedBefore: Date,
  ): Promise<{ runId: string; secretRef: string }[]>;

  /** Only if the reference is still `secretRef`. */
  clearMcpTokensSecret(runId: string, secretRef: string): Promise<void>;

  /** Every token snapshot reference any Run holds; the orphan sweep keeps exactly these. */
  listMcpTokensSecretRefs(): Promise<string[]>;
}
