import { Inject, Injectable } from '@nestjs/common';
import { ProjectReach } from '../../../domain/value-objects/project-reach.js';
import type { ReachableProjects } from '../../../domain/value-objects/reachable-projects.js';
import { isRunId } from '../../../domain/value-objects/run-id.js';
import { runView, stepUsageView, type RunUsageView, type RunView } from '../../run-view.js';
import {
  PREPARED_FOLLOW_UP_REPOSITORY,
  type PreparedFollowUpRepository,
} from '../../../domain/repositories/prepared-follow-up-repository.js';
import { RUN_REPOSITORY, type RunRepository } from '../../../domain/repositories/run-repository.js';
import type { FollowUpView } from '../../../domain/value-objects/follow-up-view.js';
import {
  MERGED_RUN_PREVIEWS,
  type MergedRunPreviews,
  type PreviewOfMergeState,
} from '../../../../environments/contracts/index.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import { RETENTION_POLICY, type RetentionPolicy } from '../../ports/retention-policy.js';
import { WORKER_LEASE, type WorkerLease } from '../../ports/worker-lease.js';
import { MERGE_SETTINGS, type MergeSettings } from '../../ports/merge-settings.js';
import {
  MERGE_APPROVAL_REPOSITORY,
  type MergeApprovalRepository,
} from '../../../domain/repositories/merge-approval-repository.js';
import type { MergeApproval } from '../../../domain/entities/merge-approval.js';
import { mergeApprovalView, type MergeApprovalView } from '../../merge-approval-view.js';
import { WORKER_STATUS_STORE, type WorkerStatusStore } from '../../ports/worker-status-store.js';
import { Lease } from '../../../domain/value-objects/lease.js';
import { WorkerPresence } from '../../../domain/value-objects/worker-presence.js';
import type { MergeUnavailableReason } from '../../../domain/value-objects/merge-unavailable-reason.js';
import { MergeAvailabilityRule } from '../../../domain/value-objects/merge-availability-rule.js';
import { RunNotFoundError } from '../../../domain/errors/run-errors.js';
import { RUN_LOG, type RunLog } from '../../ports/run-log.js';
import { RunStepTimeline } from '../../../domain/value-objects/run-step-timeline.js';
import type { RunStepOutcome } from '../../../domain/value-objects/run-step-outcome.js';

export interface GetRunInput {
  /** A Run of a Project outside it answers like a missing Run. */
  reachableProjects: ReachableProjects;
  runId: string;
}

/** One of the Run's Run steps; a step with no stored row has no Phase, part or round. */
export interface GetRunStep {
  index: number;
  phase?: number;
  part?: number;
  round?: number;
  startedAt: Date | null;
  finishedAt: Date | null;
  durationMs: number | null;
  outcome: RunStepOutcome;
  /** What the step used; `null` for a step with no stored row and for an untracked Run. */
  usage: RunUsageView | null;
}

export interface GetRunResult {
  run: RunView;
  followUp: FollowUpView;
  /** Without a host call: from the setting and the Run's remote. */
  merge: { available: true } | { available: false; reason: MergeUnavailableReason };
  /** The branch the Run's pull request merges into. */
  integrationBranch: string;
  /** `null` when the operator never approved a merge of this Run. */
  latestMergeApproval: MergeApprovalView | null;
  /** Set only when the latest approval was carried out; `null` when the Preview cannot be read. */
  previewAfterMerge: { projectId: string; state: PreviewOfMergeState } | null;
  /** The Run's Run steps, oldest first. */
  runSteps: GetRunStep[];
  /** The highest Run step number the Run may still take. */
  stepBudget: number;
}

/** Throws {@link RunNotFoundError}, also for a non-UUID id. */
@Injectable()
export class GetRunHandler {
  constructor(
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(WORKER_STATUS_STORE) private readonly workers: WorkerStatusStore,
    @Inject(PREPARED_FOLLOW_UP_REPOSITORY)
    private readonly preparedFollowUps: PreparedFollowUpRepository,
    @Inject(WORKER_LEASE) private readonly lease: WorkerLease,
    @Inject(RETENTION_POLICY) private readonly retention: RetentionPolicy,
    @Inject(MERGE_SETTINGS) private readonly mergeSettings: MergeSettings,
    @Inject(MERGE_APPROVAL_REPOSITORY) private readonly mergeApprovals: MergeApprovalRepository,
    @Inject(MERGED_RUN_PREVIEWS) private readonly previews: MergedRunPreviews,
    @Inject(RUN_LOG) private readonly log: RunLog,
  ) {}

  async execute(input: GetRunInput): Promise<GetRunResult> {
    const { runId } = input;
    const run = isRunId(runId) ? await this.runs.findById(runId) : null;
    if (!run || !ProjectReach.of(input.reachableProjects).allows(run.projectId))
      throw new RunNotFoundError();
    const now = this.clock.now();
    const over =
      this.retention.isLimited(run.retentionFacts()) &&
      this.retention.overLimit(await this.runs.findLimitedRuns([run.projectId])).has(run.id);
    const workers = {
      holderLastSeen:
        run.claim.lastClaimedBy === null
          ? undefined
          : this.workers.lastSeen(run.claim.lastClaimedBy),
      latest: this.workers.latest(),
    };
    const workerConnected = WorkerPresence.of(
      workers.latest,
      Lease.ofSeconds(this.lease.seconds),
    ).isAnyConnected(now);
    const preparedFollowUp = (await this.preparedFollowUps.findRunIdsAmong([run.id])).has(run.id);
    const approval = await this.mergeApprovals.findLatest(run.id);
    // Three reads for all the steps, never one per step.
    const [placements, usageByStep, markers] = await Promise.all([
      this.runs.listStepPlacements(run.id),
      this.runs.usageByStep(run.id),
      this.log.listStepMarkers(run.id, 8 * run.stepBudget),
    ]);
    return {
      run: runView(run, {
        workerConnected,
        preparedFollowUp,
        usage: (await this.runs.usageTotals([run.id])).get(run.id),
        usageCells: await this.runs.usageCells(run.id),
      }),
      followUp: this.retention.followUpView(
        run.followUpAvailability(workers, now, this.lease.seconds),
        run.retentionFacts(),
        over,
        now,
      ),
      merge: this.mergeAvailability(run.remoteUrl),
      integrationBranch: run.delivery.integrationBranch,
      latestMergeApproval: approval === null ? null : mergeApprovalView(approval.asOf(now)),
      previewAfterMerge: await this.previewAfterMerge(run.projectId, run.id, approval),
      runSteps: RunStepTimeline.of({
        run: {
          state: run.lifecycle.state,
          failureCode: run.lifecycle.failure?.code ?? null,
          limit: run.stepBudget,
        },
        placements,
        usage: usageByStep,
        markers,
      })
        .steps()
        .map((step) => ({
          ...step,
          usage: step.usage === null ? null : stepUsageView(run.usageRecording.tracked, step.usage),
        })),
      stepBudget: run.stepBudget,
    };
  }

  /** A Preview that cannot be read leaves the field out: the Run page never fails for it. */
  private async previewAfterMerge(
    projectId: string,
    runId: string,
    approval: MergeApproval | null,
  ): Promise<GetRunResult['previewAfterMerge']> {
    if (approval === null || !approval.isCarriedOut) return null;
    const { mergedCommit, completedAt } = approval;
    if (mergedCommit === null || completedAt === null) return null;
    try {
      const { state } = await this.previews.forMerge(projectId, runId, mergedCommit, completedAt);
      return { projectId, state };
    } catch {
      return null;
    }
  }

  private mergeAvailability(remoteUrl: string): GetRunResult['merge'] {
    const reason = MergeAvailabilityRule.of(this.mergeSettings).unavailableReason(remoteUrl);
    return reason === null ? { available: true } : { available: false, reason };
  }
}
