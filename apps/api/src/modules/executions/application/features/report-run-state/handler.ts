import { Inject, Injectable } from '@nestjs/common';
import { type McpServerStatusReport } from '../../../domain/value-objects/mcp-server-status-report.js';
import { isRunId } from '../../../domain/value-objects/run-id.js';
import { type PullRequestState } from '../../../domain/value-objects/pull-request-state.js';
import { type RunDeliveryOutcome } from '../../../domain/value-objects/run-delivery.js';
import { RunFailure } from '../../../domain/value-objects/run-failure.js';
import type { RunFailureCode } from '../../../domain/value-objects/run-failure-code.js';
import { type RunState } from '../../../domain/value-objects/run-state.js';
import { type RunWorkingCopy } from '../../../domain/value-objects/run-working-copy.js';
import { LogRedaction } from '../../../domain/value-objects/log-redaction.js';
import { RUN_REPOSITORY, type RunRepository } from '../../../domain/repositories/run-repository.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import {
  ENVIRONMENT_FILE_SNAPSHOTS,
  type EnvironmentFileSnapshots,
} from '../../ports/environment-file-snapshots.js';
import { RUN_LOG_SIGNAL, type RunLogSignal } from '../../ports/run-log-signal.js';
import { RUN_SECRET_VALUES, type RunSecretValues } from '../../ports/run-secret-values.js';
import { RunNotFoundError } from '../../../domain/errors/run-errors.js';

export interface ReportRunStateInput {
  runId: string;
  workerId: string;
  state: RunState;
  failure: { code: RunFailureCode; detail: string } | null;
  workingCopy?: RunWorkingCopy | null;
  delivery?: RunDeliveryOutcome | null;
  sessionRef?: string | null;
  pushedCommit?: string | null;
  pullRequestState?: PullRequestState | null;
  bringUpToDateStarted?: { baseCommit: string; integrationCommit: string } | null;
  unchanged?: boolean;
  unchangedDetail?: string | null;
  /** With a failure: what the CLI stated of the Run's MCP servers before the step failed. */
  mcpServers?: readonly McpServerStatusReport[] | null;
}

export type ReportRunStateResult = void;

/**
 * Decided by the Run's `reportState` under its row lock; wakes the Run's live log streams.
 * Failure detail and commit subjects are redacted with the Run's known values before storing.
 * Throws {@link RunNotFoundError}, `RunNotHeldError` or `IllegalRunTransitionError`.
 */
@Injectable()
export class ReportRunStateHandler {
  constructor(
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RUN_LOG_SIGNAL) private readonly signal: RunLogSignal,
    @Inject(ENVIRONMENT_FILE_SNAPSHOTS) private readonly snapshots: EnvironmentFileSnapshots,
    @Inject(RUN_SECRET_VALUES) private readonly secrets: RunSecretValues,
  ) {}

  async execute(input: ReportRunStateInput): Promise<ReportRunStateResult> {
    if (!isRunId(input.runId)) throw new RunNotFoundError();
    const report = await this.redacted(input);
    let applied = false;
    // Under the Run's row lock, a cancel, an Answer or a sweep that came first is seen as the state
    // it left.
    const changed = await this.runs.change(report.runId, (run) => {
      applied = run.reportState(
        report.workerId,
        {
          state: report.state,
          failure: report.failure,
          workingCopy: report.workingCopy ?? null,
          delivery: report.delivery ?? null,
          sessionRef: report.sessionRef ?? null,
          pushedCommit: report.pushedCommit ?? null,
          bringUpToDateStarted: report.bringUpToDateStarted ?? null,
          unchanged: report.unchanged === true,
          unchangedDetail: report.unchangedDetail ?? null,
        },
        this.clock.now(),
      );
      // A server that did not answer is only noted: it never changes how the Run ended.
      if (applied && report.mcpServers) run.noteMcpServerStatuses(report.mcpServers);
    });
    if (!changed) throw new RunNotFoundError();
    if (!applied) return;
    if (report.failure?.code === 'preparation_failed' && report.pullRequestState) {
      const observed = report.pullRequestState;
      const at = this.clock.now();
      await this.runs.change(changed.id, (run) => run.recordObservedPullRequestState(observed, at));
    }
    this.signal.notify(changed.id);
    // A failed delivery that can be retried, or a Run that can resume after the usage limit, keeps
    // its snapshot. A bring-up request that changed nothing leaves the Run as
    // it was, snapshot included.
    if (!report.unchanged && changed.releasesEnvironmentFileAfterReport()) {
      await this.snapshots.releaseFor(changed.id);
    }
  }

  private async redacted(
    input: ReportRunStateInput,
  ): Promise<Omit<ReportRunStateInput, 'failure'> & { failure: RunFailure | null }> {
    if (!input.failure && !input.workingCopy && !input.unchangedDetail) {
      return { ...input, failure: null };
    }
    const redaction = LogRedaction.of(await this.secrets.forRun(input.runId));
    return {
      ...input,
      unchangedDetail: input.unchangedDetail
        ? cutDetail(redaction.failure({ code: 'unknown', detail: input.unchangedDetail })).detail
        : input.unchangedDetail,
      failure: input.failure && cutDetail(redaction.failure(input.failure)),
      workingCopy: input.workingCopy ? redaction.workingCopy(input.workingCopy) : input.workingCopy,
    };
  }
}

/** Redaction can lengthen the detail; it is stored within the contract's limit. */
function cutDetail(failure: RunFailure): RunFailure {
  return RunFailure.of(failure.code, failure.detail);
}
