import type { Run } from '../domain/entities/run.js';
import type { Provider } from '../domain/value-objects/provider.js';
import type { RunAgentData } from '../domain/value-objects/run-agent.js';
import type { RunPhaseView } from '../domain/value-objects/run-phase-view.js';
import type { RunWorkflowData } from '../domain/value-objects/run-workflow.js';
import type { RunCancelledBy } from '../domain/value-objects/run-cancelled-by.js';
import type { RunDeliveryState } from '../domain/value-objects/run-delivery.js';
import type { RunFailureCode } from '../domain/value-objects/run-failure-code.js';
import type { RunLimits } from '../domain/value-objects/run-limits.js';
import type { RunMessage } from '../domain/value-objects/run-message.js';
import type { RunQuestion } from '../domain/value-objects/run-question.js';
import type { PullRequestRefreshOutcome } from '../domain/value-objects/pull-request-refresh-outcome.js';
import type { FailingChecksPreparationOutcome } from '../domain/value-objects/failing-checks-preparation-outcome.js';
import type { RunPullRequestChecks } from '../domain/value-objects/run-pull-request-checks.js';
import type { RunState } from '../domain/value-objects/run-state.js';
import type { RunWaiting } from '../domain/value-objects/run-waiting.js';
import type { PullRequestState } from '../domain/value-objects/pull-request-state.js';
import type { RunWorkingCopy } from '../domain/value-objects/run-working-copy.js';
import { RunUsage } from '../domain/value-objects/run-usage.js';
import { PhaseUsage } from '../domain/value-objects/phase-usage.js';
import type { StepUsageTotals, UsageCell } from '../domain/repositories/run-repository.js';

/** A Run's Token usage as the operator sees it. */
export interface RunUsageView {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number | null;
  complete: boolean;
  costComplete: boolean;
  pricesAsOf: string | null;
}

/** What a Phase used in one part of the Run. */
export interface PartUsageView {
  part: number;
  kind: 'first' | 'follow_up' | 'bring_up_to_date';
  usage: RunUsageView;
  /** Only when the Phase ran more than one round in the part. */
  rounds: readonly { round: number; usage: RunUsageView }[];
}

/** What a Phase used, in all, per part, and per round of the current part; `null`: no figures. */
export interface PhaseUsageView {
  usage: RunUsageView | null;
  parts: readonly PartUsageView[];
  currentRounds: readonly { round: number; usage: RunUsageView }[];
}

/** A Run as the queries and commands that show it report it: what the operator may see of it. */
export interface RunView {
  id: string;
  projectId: string;
  provider: Provider;
  /** Without its instructions in a list of Runs. */
  agent: RunAgentData;
  /** In order; shown in a single-Run answer only. */
  phases: readonly RunPhaseView[];
  /** What the Run recorded of its Workflow; `null` for a Run started with an agent. */
  workflow: RunWorkflowData | null;
  /** The send-backs used out of the Workflow's limit; `null` for a Run started with an agent. */
  sendBack: { used: number; limit: number } | null;
  /** A review Phase asked for changes: the Run delivered its pull request without an approval. */
  reviewNotPassed: boolean;
  task: string;
  state: RunState;
  startCommit: string;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  failure: { code: RunFailureCode; detail: string } | null;
  workingCopy: RunWorkingCopy | null;
  environmentFileSupplied: boolean;
  limits: RunLimits;
  stepCount: number;
  stepsInPart: number;
  followUpCount: number;
  /** Per commit of the Working copy; `null` when unknown. */
  commitsPushed: readonly boolean[] | null;
  cancelRequestedAt: Date | null;
  cancellation: { by: RunCancelledBy; reason: string } | null;
  delivery: RunDeliveryState | null;
  pullRequest: { url: string; number: number } | null;
  deliveryRequested: boolean;
  pullRequestStatus: {
    state: PullRequestState | null;
    behindBy: number | null;
    aheadBy: number | null;
    mergeable: boolean | null;
    refreshedAt: Date | null;
    refreshError: string | null;
    retryAt: Date | null;
    refresh: PullRequestRefreshOutcome;
    checks: RunPullRequestChecks | null;
    checksOnOtherCommit: boolean;
    preparation: FailingChecksPreparationOutcome;
    prepareError: string | null;
    closedFromStudioAt: Date | null;
    runBranchDeletedAt: Date | null;
    runBranchDeletionFailure: string | null;
  };
  failingChecks: readonly string[];
  resumable: boolean;
  question: RunQuestion | null;
  /** Why the Run waits for the operator; `null` when it does not wait. */
  waiting: RunWaiting | null;
  /** Empty in a list of Runs. */
  messages: RunMessage[];
  /** Token usage and Estimated cost of every Run step; `null` for a Run that never recorded it. */
  usage: RunUsageView | null;
  /** One per Phase, in order; empty in a list of Runs. */
  phaseUsage: readonly PhaseUsageView[];
}

export interface RunViewFacts {
  /** Unknown (`undefined`) in a list: the worker is then not treated as disconnected. */
  workerConnected?: boolean;
  preparedFollowUp: boolean;
  /** What the Run's stored steps add up to; `undefined` for a Run without a stored step. */
  usage?: StepUsageTotals | undefined;
  /** What the Run's stored steps add up to per Phase, part and round; left out in a list. */
  usageCells?: readonly UsageCell[] | undefined;
}

export function runView(run: Run, facts: RunViewFacts): RunView {
  const { lifecycle, delivery, progress, pullRequestStatus: status } = run;
  return {
    id: run.id,
    projectId: run.projectId,
    provider: run.provider,
    agent: run.agent.toData(),
    phases: run.phases,
    workflow: run.workflow === null ? null : run.workflow.toData(),
    sendBack: run.sendBack,
    reviewNotPassed: run.reviewNotPassed,
    task: run.task,
    state: lifecycle.state,
    startCommit: run.startCommit,
    createdAt: run.createdAt,
    startedAt: lifecycle.startedAt,
    finishedAt: lifecycle.finishedAt,
    failure: lifecycle.failure
      ? { code: lifecycle.failure.code, detail: lifecycle.failure.detail }
      : null,
    workingCopy: run.workingCopy,
    environmentFileSupplied: run.claim.environmentFileSupplied,
    limits: progress.limits,
    stepCount: progress.stepCount,
    stepsInPart: progress.stepsInPart,
    followUpCount: progress.followUpCount,
    commitsPushed: run.commitsPushed(),
    cancelRequestedAt: lifecycle.cancelRequestedAt,
    cancellation: lifecycle.cancellation
      ? { by: lifecycle.cancellation.by, reason: lifecycle.cancellation.reason }
      : null,
    delivery: delivery.state,
    pullRequest: delivery.pullRequest,
    deliveryRequested: delivery.requested,
    pullRequestStatus: {
      state: status.state,
      behindBy: status.behindBy,
      aheadBy: status.aheadBy,
      mergeable: status.mergeable,
      refreshedAt: status.refreshedAt,
      refreshError: status.refreshError,
      retryAt: status.retryAt,
      refresh: status.refreshOutcome(facts.workerConnected),
      checks: status.checks,
      checksOnOtherCommit: status.checksOnOtherCommit(delivery.pushedCommit),
      preparation: status.preparationOutcome(facts.workerConnected, facts.preparedFollowUp),
      prepareError: status.prepareError,
      closedFromStudioAt: status.closedFromStudioAt,
      runBranchDeletedAt: status.runBranchDeletedAt,
      runBranchDeletionFailure: status.runBranchDeletionFailure,
    },
    failingChecks: [...run.failingChecks],
    resumable: run.resumable,
    question: run.openQuestion,
    waiting: run.waiting,
    messages: [...run.conversation.messages],
    usage: runUsageView(RunUsage.of(run.usageRecording, facts.usage)),
    phaseUsage: phaseUsageViews(run, facts.usageCells),
  };
}

function phaseUsageViews(run: Run, cells: readonly UsageCell[] | undefined): PhaseUsageView[] {
  if (cells === undefined) return [];
  const usage = PhaseUsage.of(run.usageRecording, cells);
  const kinds = run.conversation.messages
    .filter((message) => message.kind === 'follow_up')
    .map((message) => (message.source === 'bring_up_to_date' ? 'bring_up_to_date' : 'follow_up'));
  const viewOf = (figures: RunUsage | null) => (figures === null ? null : runUsageView(figures));
  const roundsOf = (rounds: ReturnType<PhaseUsage['rounds']>) =>
    rounds.map(({ round, usage: figures }) => ({ round, usage: runUsageView(figures)! }));
  return run.phases.map((phase) => ({
    usage: viewOf(usage.phase(phase.position)),
    parts: usage.parts(phase.position).map((part) => ({
      part: part.part,
      kind: part.part === 0 ? 'first' : (kinds[part.part - 1] ?? 'follow_up'),
      usage: runUsageView(part.usage)!,
      rounds: roundsOf(part.rounds),
    })),
    currentRounds: roundsOf(usage.rounds(phase.position, run.progress.followUpCount)),
  }));
}

/** `null` for a Run that never recorded Token usage. */
function runUsageView(usage: RunUsage): RunUsageView | null {
  if (!usage.isRecorded) return null;
  const { totals } = usage;
  return {
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    cacheReadTokens: totals.cacheReadTokens,
    cacheWriteTokens: totals.cacheWriteTokens,
    estimatedCostUsd: usage.estimatedCostUsd,
    complete: usage.isComplete,
    costComplete: usage.isCostComplete,
    pricesAsOf: totals.pricesAsOf,
  };
}
