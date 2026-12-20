import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  RUN_DIFF_REPOSITORY,
  type RunDiffRepository,
} from '../../../domain/repositories/run-diff-repository.js';
import {
  AGENT_SKILLS,
  type AgentSkills,
  type RunSkillDescription,
} from '../../../../agents/contracts/index.js';
import { SkillsRefusal } from '../../../domain/value-objects/skills-refusal.js';
import { SECRET_STORE, type SecretStore } from '../../../../../platform/secrets/index.js';
import {
  PROJECT_DIRECTORY,
  type ProjectDirectory,
  ENVIRONMENT_FILES,
  type EnvironmentFiles,
} from '../../../../projects/contracts/index.js';
import { PROJECT_MCP_SERVERS, type ProjectMcpServers } from '../../../../mcp/contracts/index.js';
import {
  RUN_ENVIRONMENT_FILE_SECRET_OWNER,
  RUN_MCP_TOKENS_SECRET_OWNER,
} from '../../ports/environment-file-snapshots.js';
import { IllegalRunTransitionError, RunNotHeldError } from '../../../domain/errors/run-errors.js';
import type { Run } from '../../../domain/entities/run.js';
import type { Provider } from '../../../domain/value-objects/provider.js';
import type { RunAgentData } from '../../../domain/value-objects/run-agent.js';
import type { RunHandOut } from '../../../domain/value-objects/run-hand-out.js';
import type { RunPhaseFinding } from '../../../domain/value-objects/run-phase-finding.js';
import type { RunState } from '../../../domain/value-objects/run-state.js';
import { RunFailure } from '../../../domain/value-objects/run-failure.js';
import { RunMcpServers } from '../../../domain/value-objects/run-mcp-servers.js';
import { RunMcpTokens } from '../../../domain/value-objects/run-mcp-tokens.js';
import { RUN_LOG, type RunLog } from '../../ports/run-log.js';
import { WORKFLOW_PLANS, type WorkflowPlans } from '../../../contracts/index.js';
import { RUN_REPOSITORY, type RunRepository } from '../../../domain/repositories/run-repository.js';
import { CLOCK, type Clock } from '../../ports/clock.js';
import {
  ENVIRONMENT_FILE_SNAPSHOTS,
  type EnvironmentFileSnapshots,
} from '../../ports/environment-file-snapshots.js';
import { LongWaitRule } from '../../../domain/value-objects/long-wait-rule.js';
import { LostWorkerRule } from '../../../domain/value-objects/lost-worker-rule.js';
import { OverdueStepRule } from '../../../domain/value-objects/overdue-step-rule.js';
import { WORKER_LEASE, type WorkerLease } from '../../ports/worker-lease.js';

const ENVIRONMENT_FILE_UNAVAILABLE = RunFailure.of(
  'preparation_failed',
  "Studio could not read the project's Environment file for this run. Start the run again; " +
    'if it keeps failing, set the Environment file again.',
);

const MCP_SERVERS_UNAVAILABLE = RunFailure.of(
  'preparation_failed',
  "Studio could not read the project's MCP servers for this run. Start the run again; if it " +
    'keeps failing, check the MCP servers of the project.',
);

/** What a Run's skills are described as when its recorded skills cannot be judged. */
const SKILLS_UNAVAILABLE = RunFailure.of(
  'skills_unusable',
  "The agent's skills are no longer available in the definitions Repository at the commit this run recorded. Start a new run.",
);
const SKILLS_UNREADABLE = RunFailure.of(
  'preparation_failed',
  "The agent's skills could not be read from the definitions Repository right now. Start the run again to try again.",
);

/** The object ids a claimed Run's agent worker resumes its diffs from. */
export interface ClaimedDiffState {
  resultTree: string;
  resultCommit: string;
  previousTree: string;
  previousCommit: string;
  pushedCommit?: string;
}

/** The Phase of a Workflow Run a claim is for. */
export interface ClaimedPhase {
  position: number;
  itemId: string;
  count: number;
  kind: 'work' | 'review';
  /** The Workflow ends after this Phase's `done` (a review: `approved`): the Run delivers then. */
  final: boolean;
  /** A review Phase: the Workflow ends after `changes_requested` too (no send-back is left). */
  endsOnChangesRequested?: boolean;
  /** A review Phase that will send work back on `changes_requested`: where, and the round. */
  sendBackTo?: { itemId: string; round: number; limit: number };
  /**
   * A Phase of a send-back round: the work Phase is told `findings` and the review's `report`
   * (untrusted text of the review before it), the review that runs again has neither.
   */
  sendBack?: { round: number; limit: number; findings: RunPhaseFinding[]; report?: string };
  followUp?: { findings: RunPhaseFinding[]; report?: string };
  instructions?: string;
  /** What the Phase before reported; only for a Phase after the first. */
  previous?: { itemId: string; agent: string; summary: string };
  /** What the operator wrote at the Checkpoint before this Phase: untrusted text. */
  checkpointComment?: string;
}

/** What the agent worker needs to prepare and run a claimed Run. */
export interface ClaimedRun {
  id: string;
  projectId: string;
  provider: Provider;
  /** The agent the Run recorded at start; every claim hands it out unchanged. */
  agent: RunAgentData;
  /** The recorded skills with their description at the recorded commit; empty for none. */
  skills: RunSkillDescription[];
  /**
   * The Project's MCP servers as the Run recorded them; empty for none. The token of a server that
   * has one is only here, for the worker that claims the Run: never logged, never in a view.
   */
  mcpServers: { name: string; url: string; token?: string }[];
  task: string;
  /** Set when the Task was taken from a GitHub Issue: the agent gets it marked as data. */
  issue?: { number: number };
  startCommit: string;
  remoteUrl: string;
  integrationBranch: string;
  state: RunState;
  workingCopy: { runBranch: string } | null;
  pullRequest: { number: number } | null;
  sessionRef: string | null;
  pushedCommit: string | null;
  followUpCount: number;
  stepsBeforePart: number;
  limits: { stepMinutes: number; maxSteps: number };
  handOut: Exclude<RunHandOut, { kind: 'refused' }>;
  /** Only for a Run started with a Workflow. */
  phase?: ClaimedPhase;
  /** Test values only; goes to the claiming worker, never logged. */
  environmentFile: { path: string; content: string } | null;
  replaceEnvironmentFile: boolean;
  /** Never committed or pushed. */
  studioPaths: string[];
  completedSteps: number;
  nextSeq: number;
  diffState?: ClaimedDiffState | null;
}

type ClaimExtras = Pick<
  ClaimedRun,
  | 'environmentFile'
  | 'replaceEnvironmentFile'
  | 'studioPaths'
  | 'completedSteps'
  | 'nextSeq'
  | 'diffState'
  | 'skills'
  | 'phase'
> & { mcpServers?: McpServerList };

const claimedRun = (
  run: Run,
  handOut: ClaimedRun['handOut'],
  extras: ClaimExtras,
  tokens: RunMcpTokens = RunMcpTokens.of([]),
): ClaimedRun => ({
  id: run.id,
  projectId: run.projectId,
  provider: run.provider,
  agent: run.agent.toData(),
  mcpServers: withTokens(run.mcpServers.forClaim(), tokens),
  task: run.task,
  ...(run.issue === null ? {} : { issue: { number: run.issue.number } }),
  startCommit: run.startCommit,
  remoteUrl: run.remoteUrl,
  integrationBranch: run.delivery.integrationBranch,
  state: run.lifecycle.state,
  workingCopy: run.workingCopy ? { runBranch: run.workingCopy.runBranch } : null,
  pullRequest: run.delivery.pullRequest ? { number: run.delivery.pullRequest.number } : null,
  sessionRef: run.claim.sessionRef,
  pushedCommit: run.delivery.pushedCommit,
  followUpCount: run.progress.followUpCount,
  stepsBeforePart: run.progress.stepsBeforePart,
  limits: {
    stepMinutes: run.progress.limits.stepMinutes,
    maxSteps: run.progress.limits.maxSteps,
  },
  handOut,
  ...extras,
});

export interface ClaimRunInput {
  workerId: string;
}

export type ClaimRunResult = ClaimedRun | null;

const studioPathsOf = (run: Run): string[] =>
  run.claim.environmentFilePath ? [run.claim.environmentFilePath] : [];

type McpServerList = { name: string; url: string; token?: string }[];

const withTokens = (
  servers: readonly { name: string; url: string }[],
  tokens: RunMcpTokens,
): McpServerList =>
  servers.map((server) => {
    const token = tokens.forServer(server.name);
    return token === undefined ? server : { ...server, token };
  });

const SNAPSHOT_FAILED = Symbol('SNAPSHOT_FAILED');
const SKILLS_FAILED = Symbol('SKILLS_FAILED');

/**
 * `null` when no Run is eligible. A resume goes only to the worker that last claimed the Run. A
 * Follow-up, or a usage-limit resume inside one, takes the Project's current Environment file,
 * and a Follow-up its current MCP servers; other resumes keep their snapshots. The definitions Project's Runs are never handed out.
 */
@Injectable()
export class ClaimRunHandler {
  private readonly logger = new Logger('ClaimRun');

  constructor(
    @Inject(PROJECT_DIRECTORY) private readonly projectDirectory: ProjectDirectory,
    @Inject(RUN_REPOSITORY) private readonly runs: RunRepository,
    @Inject(RUN_LOG) private readonly logs: RunLog,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(WORKER_LEASE) private readonly lease: WorkerLease,
    @Inject(ENVIRONMENT_FILES) private readonly environmentFiles: EnvironmentFiles,
    @Inject(SECRET_STORE) private readonly secrets: SecretStore,
    @Inject(ENVIRONMENT_FILE_SNAPSHOTS) private readonly snapshots: EnvironmentFileSnapshots,
    @Inject(RUN_DIFF_REPOSITORY) private readonly diffs: RunDiffRepository,
    @Inject(AGENT_SKILLS) private readonly agentSkills: AgentSkills,
    @Inject(WORKFLOW_PLANS) private readonly plans: WorkflowPlans,
    @Inject(PROJECT_MCP_SERVERS) private readonly mcpServers: ProjectMcpServers,
  ) {}

  async execute(input: ClaimRunInput): Promise<ClaimRunResult> {
    const { workerId } = input;
    const now = this.clock.now();
    // Sweeps first, so lost workers free their places and long-waiting Runs
    // end before the hand-out.
    const lost = LostWorkerRule.at(now, this.lease.seconds);
    await this.runs.failStaleClaims(lost.staleBefore, lost.failure, lost.deliveryFailure, now);
    for (const waiting of await this.runs.listWaiting()) {
      const cancellation = LongWaitRule.at(now).cancellationFor(waiting.sweepFacts());
      // An answer or an operator's cancel in between wins: the Run then refuses.
      if (cancellation) {
        await this.runs.change(waiting.id, (locked) => {
          locked.cancelAfterWaiting(cancellation, now);
        });
      }
    }
    const overdue = OverdueStepRule.at(now);
    await this.runs.timeOutOverdueSteps(overdue.now, overdue.graceMinutes);
    const excluded = await this.projectDirectory.definitionsProjectId();
    for (;;) {
      const run = await this.runs.claimNext(workerId, now, excluded);
      if (!run) return null;
      const handOut = run.handOut();
      // The total bounds the Phases of a Workflow together: no Phase starts beyond it.
      if (
        run.workflow !== null &&
        handOut.kind !== 'refused' &&
        handOut.kind !== 'deliver' &&
        run.progress.reachedStepTotal
      ) {
        await this.fail(run, workerId, run.progress.totalStepLimitFailure(), now);
        continue;
      }
      switch (handOut.kind) {
        case 'refused':
          if (handOut.as === 'delivery') {
            await this.failDelivery(run, workerId, handOut.failure, now);
            await this.snapshots.releaseFor(run.id);
          } else {
            await this.fail(run, workerId, handOut.failure, now);
          }
          continue;
        case 'deliver': {
          // A delivery checks that no commit holds a copy of a skill file, so it needs the skills.
          const skills = await this.describeSkills(run, workerId, now, 'delivery');
          if (skills === SKILLS_FAILED) continue;
          return claimedRun(run, handOut, {
            skills,
            environmentFile: null,
            replaceEnvironmentFile: false,
            studioPaths: studioPathsOf(run),
            ...(await this.progress(run)),
          });
        }
        case 'next_phase': {
          const skills = await this.describeSkills(run, workerId, now, 'step');
          if (skills === SKILLS_FAILED) continue;
          // The Working copy and its Environment file are the ones the Phase before used.
          const kept = await this.storedTokens(run, workerId, now);
          if (kept === SNAPSHOT_FAILED) continue;
          return claimedRun(
            run,
            handOut,
            {
              skills,
              environmentFile: null,
              replaceEnvironmentFile: false,
              studioPaths: studioPathsOf(run),
              ...this.phaseOf(run),
              ...(await this.progress(run)),
            },
            kept,
          );
        }
        case 'resume': {
          const skills = await this.describeSkills(run, workerId, now, 'step');
          if (skills === SKILLS_FAILED) continue;
          if (!handOut.newEnvironmentFile) {
            const kept = await this.storedTokens(run, workerId, now);
            if (kept === SNAPSHOT_FAILED) continue;
            return claimedRun(
              run,
              handOut,
              {
                skills,
                environmentFile: null,
                replaceEnvironmentFile: false,
                studioPaths: studioPathsOf(run),
                ...this.phaseOf(run),
                ...(await this.progress(run)),
              },
              kept,
            );
          }
          const taken = await this.snapshot(run, workerId, now, {
            replace: true,
            servers: handOut.reason === 'follow_up' || handOut.reason === 'bring_up_to_date',
          });
          if (taken === SNAPSHOT_FAILED) continue;
          const { environmentFile } = taken;
          // Servers not taken again keep the tokens the Run has.
          const kept =
            taken.mcpServers === undefined
              ? await this.storedTokens(run, workerId, now)
              : undefined;
          if (kept === SNAPSHOT_FAILED) continue;
          return claimedRun(
            run,
            handOut,
            {
              skills,
              environmentFile,
              replaceEnvironmentFile: true,
              // The earlier file's path too: the worker removes it, and it is never committed.
              studioPaths: [
                ...new Set([
                  ...studioPathsOf(run),
                  ...(environmentFile ? [environmentFile.path] : []),
                ]),
              ],
              ...(taken.mcpServers === undefined ? {} : { mcpServers: taken.mcpServers }),
              ...this.phaseOf(run),
              ...(await this.progress(run)),
            },
            kept,
          );
        }
        case 'start': {
          const skills = await this.describeSkills(run, workerId, now, 'step');
          if (skills === SKILLS_FAILED) continue;
          const taken = await this.snapshot(run, workerId, now, { replace: false, servers: true });
          if (taken === SNAPSHOT_FAILED) continue;
          const { environmentFile } = taken;
          return claimedRun(run, handOut, {
            skills,
            environmentFile,
            replaceEnvironmentFile: false,
            studioPaths: environmentFile ? [environmentFile.path] : [],
            ...(taken.mcpServers === undefined ? {} : { mcpServers: taken.mcpServers }),
            ...this.phaseOf(run),
            completedSteps: 0,
            nextSeq: 1,
          });
        }
      }
    }
  }

  /**
   * The Phase a Workflow Run's claim is for; the Workflow decides whether this Phase is the last,
   * from the plan the Run recorded. Nothing for a Run started with an agent.
   */
  private phaseOf(run: Run): { phase?: ClaimedPhase } {
    const { workflow } = run;
    if (workflow === null) return {};
    const position = run.currentPhase;
    const item = workflow.phases[position]!;
    const review = item.kind === 'review';
    const state = { used: run.sendBacksUsed, returnTo: run.sendBackReview };
    const next = this.plans.next(workflow.toData(), position, review ? 'approved' : 'done', state);
    const asked = review
      ? this.plans.next(workflow.toData(), position, 'changes_requested', state)
      : undefined;
    const round = run.sendBackClaim;
    // A send-back round's work Phase continues its own session: what the Phase before it said was
    // told long ago, and no Checkpoint comment is read again.
    // A review that runs again is told what the work Phase it sent back reported.
    const back = round?.returning
      ? this.plans.next(workflow.toData(), position, 'changes_requested', { used: 0 })
      : undefined;
    const beforeAt = back?.kind === 'send_back' ? back.position : position - 1;
    const before = position > 0 && round?.returning !== false ? run.phases[beforeAt] : undefined;
    const comment = round === null ? run.phases[position]!.checkpointComment : null;
    const handed = run.followUpClaim;
    return {
      phase: {
        position,
        itemId: item.id,
        count: run.phases.length,
        kind: item.kind,
        // A Checkpoint after the Phase is not an end: the Run waits there, the Phase hands on.
        final: next.kind === 'end',
        ...(asked === undefined ? {} : { endsOnChangesRequested: asked.kind === 'end' }),
        ...(asked?.kind === 'send_back'
          ? {
              sendBackTo: {
                itemId: workflow.phases[asked.position]!.id,
                round: run.sendBacksUsed + 1,
                limit: workflow.sendBacks,
              },
            }
          : {}),
        ...(round === null
          ? {}
          : {
              sendBack: {
                round: round.round,
                limit: round.limit,
                findings: round.findings.map(cutFinding),
                ...(round.report === null ? {} : { report: cutReport(round.report) }),
              },
            }),
        ...(handed === null
          ? {}
          : {
              followUp: {
                findings: handed.findings.map(cutFinding),
                ...(handed.report === null ? {} : { report: cutReport(handed.report) }),
              },
            }),
        ...(item.instructions === undefined || item.instructions === ''
          ? {}
          : { instructions: item.instructions }),
        ...(before === undefined
          ? {}
          : {
              previous: {
                itemId: before.itemId ?? '',
                agent: before.agent.name,
                summary: cutReport(before.summary ?? ''),
              },
            }),
        ...(comment === null ? {} : { checkpointComment: cutReport(comment) }),
      },
    };
  }

  /**
   * The Run's recorded skills with their descriptions at the recorded commit. A skill that cannot
   * be judged fails the Run; for a delivery retry it fails the delivery (`delivery_failed`).
   */
  private async describeSkills(
    run: Run,
    workerId: string,
    now: Date,
    as: 'step' | 'delivery',
  ): Promise<RunSkillDescription[] | typeof SKILLS_FAILED> {
    const { agent } = run;
    if (agent.skills.length === 0 || agent.commit === null) return [];
    let failure: RunFailure | undefined;
    try {
      const read = await this.agentSkills.describe(agent.skills, agent.commit);
      if (read.status === 'found') return read.skills;
      failure =
        read.status === 'invalid'
          ? RunFailure.of('skills_unusable', SkillsRefusal.of(read.problems).detail)
          : read.status === 'unavailable'
            ? SKILLS_UNAVAILABLE
            : SKILLS_UNREADABLE;
    } catch (error) {
      this.logger.error(`The skills of run ${run.id} could not be read: ${errorName(error)}`);
      failure = SKILLS_UNREADABLE;
    }
    if (as === 'delivery') {
      await this.failDelivery(
        run,
        workerId,
        RunFailure.of(
          'delivery_failed',
          `The delivery was not retried, because the agent's skills could not be checked before the push. ${failure.detail}`,
        ),
        now,
      );
      await this.snapshots.releaseFor(run.id);
    } else {
      await this.fail(run, workerId, failure, now);
    }
    return SKILLS_FAILED;
  }

  /**
   * The Project's current Environment file (`null` when it has none) and, when `servers` is set,
   * its MCP servers with their tokens (one secret of the Run, the earlier one deleted), recorded
   * in one change. A failure fails the Run. `replace` deletes the earlier file snapshot first.
   */
  private async snapshot(
    run: Run,
    workerId: string,
    now: Date,
    options: { replace: boolean; servers: boolean },
  ): Promise<
    | { environmentFile: { path: string; content: string } | null; mcpServers?: McpServerList }
    | typeof SNAPSHOT_FAILED
  > {
    let secretRef: string | undefined;
    let tokensRef: string | null | undefined;
    let failure = ENVIRONMENT_FILE_UNAVAILABLE;
    try {
      let mcpServers: McpServerList | undefined;
      if (options.servers) {
        failure = MCP_SERVERS_UNAVAILABLE;
        const projectServers = await this.mcpServers.forProject(run.projectId);
        const tokens = RunMcpTokens.of(projectServers);
        mcpServers = withTokens(RunMcpServers.taken(projectServers).forClaim(), tokens);
        tokensRef = tokens.isEmpty
          ? null
          : await this.secrets.put(tokens.serialize(), { owner: RUN_MCP_TOKENS_SECRET_OWNER });
        failure = ENVIRONMENT_FILE_UNAVAILABLE;
        await this.snapshots.releaseFor(run.id, 'mcp_tokens');
      }
      if (options.replace) await this.snapshots.releaseFor(run.id, 'environment_file');
      const file = await this.environmentFiles.forProject(run.projectId);
      const kept = mcpServers === undefined ? {} : { mcpServers };
      if (!file) {
        // A claim that does not replace has no file to record (nothing was supplied before).
        if (options.replace || mcpServers !== undefined) {
          await this.record(run.id, workerId, options.replace ? null : undefined, {
            servers: mcpServers,
            tokensRef,
          });
        }
        return { environmentFile: null, ...kept };
      }
      secretRef = await this.secrets.put(file.content, {
        owner: RUN_ENVIRONMENT_FILE_SECRET_OWNER,
      });
      await this.record(
        run.id,
        workerId,
        { path: file.path, secretRef },
        { servers: mcpServers, tokensRef },
      );
      return { environmentFile: file, ...kept };
    } catch (error) {
      // Only the error's class name: nothing logged here can hold the content or a token.
      this.logger.error(
        `The Environment file or the MCP servers of run ${run.id} could not be prepared: ${errorName(error)}`,
      );
    }
    if (secretRef !== undefined) await this.secrets.delete(secretRef).catch(() => undefined);
    if (typeof tokensRef === 'string') await this.secrets.delete(tokensRef).catch(() => undefined);
    await this.fail(run, workerId, failure, now);
    return SNAPSHOT_FAILED;
  }

  /**
   * The tokens the Run took with its servers, for a claim that does not take them again. A Run
   * whose servers had a token that cannot be read fails: it never runs without it.
   */
  private async storedTokens(
    run: Run,
    workerId: string,
    now: Date,
  ): Promise<RunMcpTokens | typeof SNAPSHOT_FAILED> {
    if (!run.mcpServers.hasTokens) return RunMcpTokens.of([]);
    try {
      const secretRef = await this.runs.findMcpTokensSecret(run.id);
      if (secretRef === null) throw new Error('The Run has no token snapshot.');
      return RunMcpTokens.parse(await this.secrets.get(secretRef));
    } catch (error) {
      this.logger.error(
        `The MCP server tokens of run ${run.id} could not be read: ${errorName(error)}`,
      );
    }
    await this.fail(run, workerId, MCP_SERVERS_UNAVAILABLE, now);
    return SNAPSHOT_FAILED;
  }

  private async progress(
    run: Run,
  ): Promise<{ completedSteps: number; nextSeq: number; diffState: ClaimedDiffState | null }> {
    const [lastSeq, diffState] = await Promise.all([
      this.logs.lastSeq(run.id),
      this.diffs.findState(run.id),
    ]);
    return {
      completedSteps: run.progress.stepCount,
      nextSeq: lastSeq + 1,
      diffState: diffState === null ? null : diffState.toData(),
    };
  }

  /**
   * The Run holds the file, the servers and their tokens only while this worker still holds it
   * preparing. `undefined` leaves the file, or the servers with their tokens, as they are.
   */
  private async record(
    runId: string,
    workerId: string,
    file: { path: string; secretRef: string } | null | undefined,
    servers: { servers: McpServerList | undefined; tokensRef: string | null | undefined },
  ): Promise<void> {
    const recorded = await this.runs.change(runId, (run) => {
      if (file !== undefined) run.recordEnvironmentFile(workerId, file);
      if (servers.servers !== undefined) {
        run.recordMcpServers(workerId, servers.servers, servers.tokensRef ?? null);
      }
    });
    if (!recorded) throw new Error('The run is no longer held for its claim.');
  }

  private async failDelivery(
    run: Run,
    workerId: string,
    failure: RunFailure,
    now: Date,
  ): Promise<void> {
    await this.runs.change(run.id, (held) => {
      try {
        held.reportState(workerId, { state: 'failed', failure }, now);
      } catch (error) {
        // Lost its claim meanwhile: nothing to finish (the sweep failed it).
        if (!(error instanceof RunNotHeldError || error instanceof IllegalRunTransitionError)) {
          throw error;
        }
      }
    });
  }

  private async fail(run: Run, workerId: string, failure: RunFailure, now: Date): Promise<void> {
    await this.runs.change(run.id, (preparing) => {
      preparing.failPreparation(workerId, failure, now);
    });
  }
}

/** Redaction can lengthen a stored summary; the claim carries at most the protocol's limit. */
const REPORT_MAX_LENGTH = 20_000;
/** The longest finding text and path the worker protocol carries. */
const FINDING_TEXT_MAX_LENGTH = 2000;
const FINDING_PATH_MAX_LENGTH = 512;
const REPORT_CUT_NOTE = '\n[... cut: the report reached the limit of Studio]';

/** A finding as the protocol carries it: the redaction may have lengthened a text. */
function cutFinding(finding: RunPhaseFinding): RunPhaseFinding {
  return {
    text: finding.text.slice(0, FINDING_TEXT_MAX_LENGTH),
    ...(finding.file === undefined ? {} : { file: finding.file.slice(0, FINDING_PATH_MAX_LENGTH) }),
    ...(finding.line === undefined ? {} : { line: finding.line }),
  };
}

function cutReport(summary: string): string {
  if (summary.length <= REPORT_MAX_LENGTH) return summary;
  return summary.slice(0, REPORT_MAX_LENGTH - REPORT_CUT_NOTE.length) + REPORT_CUT_NOTE;
}

function errorName(error: unknown): string {
  return error instanceof Error && /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : 'Error';
}
