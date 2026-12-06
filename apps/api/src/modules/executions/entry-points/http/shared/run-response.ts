import {
  mergeAvailabilitySchema,
  previewAfterMergeSchema,
  pullRequestClosureSchema,
  type PreviewAfterMerge,
} from '@agentic-studio/contracts';
import type { PhaseUsageView } from '../../../application/run-view.js';
import type { MergeApprovalView } from '../../../application/merge-approval-view.js';
import { mergeApprovalResponseSchema, toMergeApprovalResponse } from './merge-approval-response.js';
import type { RunWaiting } from '../../../domain/value-objects/run-waiting.js';
import type { GetRunStep } from '../../../application/features/get-run/handler.js';
import { RUN_STEP_OUTCOMES } from '../../../domain/value-objects/run-step-outcome.js';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const runStateSchema = z.enum([
  'queued',
  'preparing',
  'running',
  'waiting_for_operator',
  'succeeded',
  'failed',
  'cancelled',
  'timed_out',
]);

export const runProviderSchema = z.enum(['claude_code', 'codex']);

export const runFailureCodeSchema = z.enum([
  'provider_disabled',
  'preparation_failed',
  'agent_failed',
  'usage_limit',
  'worker_lost',
  'delivery_failed',
  'step_limit',
  'agent_folder_unavailable',
  'agent_folder_invalid',
  'model_not_allowed',
  'model_refused',
  'skills_unusable',
  'unknown',
]);

export const runCancelledBySchema = z.enum(['operator', 'system']);
export const runDeliverySchema = z.enum(['none', 'delivered', 'failed']);

export const pullRequestStateSchema = z.enum(['draft', 'open', 'merged', 'closed', 'missing']);

export const pullRequestCheckStateSchema = z.enum([
  'queued',
  'running',
  'passed',
  'failed',
  'skipped',
  'cancelled',
]);

export const failingChecksPreparationSchema = z.enum(['preparing', 'ready', 'failed']);

export const followUpSourceSchema = z.enum([
  'pull_request_checks',
  'bring_up_to_date',
  'review_comments',
]);

/** The agent's open question: plain text, never markup. */
export const runQuestionResponseSchema = z
  .object({
    text: z.string(),
    options: z.array(z.string()).optional(),
    recommendation: z.string().optional(),
  })
  .meta({ id: 'RunQuestion' });

/** Why a Run waits for the operator: an agent's Question, or a Checkpoint of its Workflow. */
export const runWaitingResponseSchema = z
  .object({
    reason: z.enum(['question', 'checkpoint']),
    checkpoint: z
      .object({
        id: z.string().describe('The id of the Checkpoint among the items of the Workflow.'),
        text: z.string().describe('What the Checkpoint tells the operator, plain text.'),
      })
      .optional()
      .describe('Only for the reason `checkpoint`.'),
  })
  .meta({ id: 'RunWaiting' });

export const followUpRefusalSchema = z.enum([
  'not_finished',
  'follow_up_queued',
  'pull_request_merged',
  'pull_request_closed',
  'pull_request_missing',
  'working_copy_removed',
  'no_session',
  'step_total_reached',
  'provider_unavailable',
  'worker_unavailable',
]);

export const runMessageResponseSchema = z
  .object({
    role: z.enum(['operator', 'agent', 'studio']),
    kind: z.enum(['task', 'question', 'answer', 'follow_up', 'part_end']),
    text: z.string(),
    end: z
      .object({
        state: z.enum(['succeeded', 'failed', 'cancelled', 'timed_out']),
        failureCode: runFailureCodeSchema.optional(),
        delivery: runDeliverySchema.optional(),
      })
      .meta({ id: 'RunPartEnd' })
      .optional(),
    mergedCommit: z.string().optional(),
    options: z.array(z.string()).optional(),
    recommendation: z.string().optional(),
    source: followUpSourceSchema.optional(),
    sourceCount: z.int().optional(),
    sourceAuthors: z.array(z.string()).optional(),
    findingsHanded: z
      .int()
      .min(0)
      .optional()
      .describe('A Follow-up only: how many open findings of the review it carried.'),
    at: z.iso.datetime(),
  })
  .meta({ id: 'RunMessage' });

/** The agent a Run started with, as recorded: it never changes afterwards. */
export const runAgentResponseSchema = z
  .object({
    name: z.string(),
    source: z.enum(['built_in', 'definitions']).describe('A built-in Default agent, or a folder.'),
    commit: z
      .string()
      .nullable()
      .describe(
        'The definitions Repository commit the agent was read at; null for a built-in one.',
      ),
    provider: runProviderSchema,
    model: z.string().describe('The model the definition named; `default` is the CLI own.'),
    skills: z
      .array(z.string())
      .describe(
        'The names of the skills the agent had when the Run started, at the recorded commit; empty for none.',
      ),
    instructions: z
      .string()
      .optional()
      .describe(
        'A copy of the definition instructions, plain text. Single-Run answers only; lists leave it out.',
      ),
  })
  .meta({ id: 'RunAgent' });

export const runPhaseStateSchema = z
  .enum(['pending', 'running', 'done', 'failed'])
  .describe('Whether the Phase waits, works, is done or ended without finishing.');

export const runWorkflowItemResponseSchema = z
  .object({
    id: z.string(),
    kind: z.enum(['work', 'review', 'checkpoint']),
    agent: z.string().optional().describe('The agent a Phase names; absent for a Checkpoint.'),
    instructions: z.string().optional().describe("The Phase's own instructions, when it has any."),
    text: z.string().optional().describe('What a Checkpoint tells the operator.'),
  })
  .meta({ id: 'RunWorkflowItem' });

export const runWorkflowResponseSchema = z
  .object({
    name: z.string(),
    commit: z.string().describe('The definitions Repository commit the Workflow was read at.'),
    items: z.array(runWorkflowItemResponseSchema),
  })
  .meta({ id: 'RunWorkflow' });

export const runPhaseVerdictSchema = z
  .enum(['approved', 'changes_requested'])
  .describe("A review Phase's Verdict.");

export const runPhaseFindingSchema = z
  .object({
    text: z.string().describe("The reviewer's text, plain text: never Markdown or HTML."),
    file: z
      .string()
      .optional()
      .describe('The file the finding names, as the reviewer wrote it; check it before use.'),
    line: z.int().positive().optional(),
  })
  .meta({ id: 'RunPhaseFinding' });

/** The Token usage of a Run, a Phase, a part or a round, and its Estimated cost; numbers only. */
export const runUsageResponseSchema = z
  .object({
    inputTokens: z.int().min(0).describe('Input tokens that were not read from the cache.'),
    outputTokens: z.int().min(0),
    cacheReadTokens: z.int().min(0),
    cacheWriteTokens: z.int().min(0),
    estimatedCostUsd: z
      .number()
      .min(0)
      .nullable()
      .describe(
        'The estimate in USD at the Provider list price, or the CLI own figure; the sum of the Run steps that have a cost; null when none has.',
      ),
    complete: z.boolean().describe('Every Run step of the Run reported its figures.'),
    costComplete: z.boolean().describe('Complete, and every Run step has a cost.'),
    pricesAsOf: z
      .string()
      .nullable()
      .describe('The newest date of the price table used (YYYY-MM-DD); null when none was used.'),
  })
  .meta({ id: 'RunUsage' });

export const runPhaseRoundResponseSchema = z
  .object({
    round: z.int().min(1).describe('1 the first time the Phase ran, then 2, 3, …'),
    summary: z
      .string()
      .nullable()
      .describe('What the Phase reported at the end of the round, plain text; null for none.'),
    verdict: runPhaseVerdictSchema
      .nullable()
      .describe('The Verdict a review Phase gave in the round; null for a work Phase.'),
    findings: z.array(runPhaseFindingSchema).describe('What the review found in the round.'),
    usage: runUsageResponseSchema
      .nullable()
      .describe(
        'The Token usage of the round in the Phase current part; null when the round took no Run step or the Run does not record usage.',
      ),
  })
  .meta({ id: 'RunPhaseRound' });

export const runPhasePartResponseSchema = z
  .object({
    part: z.int().min(0).describe('0 for the first run, then 1, 2, … for each Follow-up.'),
    kind: z
      .enum(['first', 'follow_up', 'bring_up_to_date'])
      .describe('What started the part: the Run itself, a Follow-up, or Bring up to date.'),
    usage: runUsageResponseSchema,
    rounds: z
      .array(
        z.object({
          round: z.int().min(1),
          firstStep: z
            .int()
            .min(1)
            .describe('The Run-wide number of the first Run step of the round: the exact order.'),
          steps: z.int().min(1).describe('The Run steps the round took.'),
          usage: runUsageResponseSchema,
        }),
      )
      .describe('The figures of each round the Phase took a Run step in, in the part.'),
  })
  .meta({ id: 'RunPhasePart' });

export const runPhaseResponseSchema = z
  .object({
    position: z.int().min(0).describe('0 for the first Phase, then 1, 2, … in order.'),
    itemId: z
      .string()
      .nullable()
      .describe('The Workflow item the Phase came from; null for a Run started with an agent.'),
    kind: z.enum(['work', 'review']).describe('A review Phase ends with a Verdict.'),
    state: runPhaseStateSchema,
    verdict: runPhaseVerdictSchema
      .nullable()
      .describe('The Verdict of a review Phase; null before one, and for a work Phase.'),
    findings: z
      .array(runPhaseFindingSchema)
      .describe('What the review found, in the reviewer’s order; empty without findings.'),
    summary: z
      .string()
      .nullable()
      .describe("What the Phase's last Run step reported, plain text; null before one."),
    checkpointComment: z
      .string()
      .max(20_000)
      .nullable()
      .describe(
        'What the operator wrote when they continued at the Checkpoint before the Phase, plain text; null for none.',
      ),
    agent: runAgentResponseSchema.omit({ instructions: true }),
    rounds: z
      .array(runPhaseRoundResponseSchema)
      .describe(
        'Each time the Phase ran, oldest first: a send-back runs it again. A Phase that ran once has one round, a Phase not reached none.',
      ),
    stepsUsed: z.int().min(0).describe('The Run steps taken in the Phase.'),
    usage: runUsageResponseSchema
      .nullable()
      .describe(
        'The Token usage of the Phase over all parts; null when it took no Run step (waiting, not reached, skipped) or the Run does not record usage.',
      ),
    parts: z
      .array(runPhasePartResponseSchema)
      .describe('The figures of the first run and of each Follow-up the Phase took a Run step in.'),
  })
  .meta({ id: 'RunPhase' });

export const runStepSummarySchema = z
  .object({
    index: z.int().min(1).describe('The Run-wide number of the Run step, from 1.'),
    phase: z
      .int()
      .min(0)
      .optional()
      .describe(
        'The position of the Phase the Run step was taken in; absent when no row is stored.',
      ),
    round: z
      .int()
      .min(1)
      .optional()
      .describe('The round of the Phase; absent for a step stored before rounds were recorded.'),
    part: z
      .int()
      .min(0)
      .optional()
      .describe('0 for the first run, then 1, 2, … per Follow-up; absent like the round.'),
    startedAt: z.iso
      .datetime()
      .nullable()
      .describe('When the worker started the last attempt of the step; null when not recorded.'),
    finishedAt: z.iso
      .datetime()
      .nullable()
      .describe('When that attempt ended; null while working and when not recorded.'),
    durationMs: z
      .int()
      .min(0)
      .nullable()
      .describe(
        'The attempts of the step that ended, added up without the time between them (a step cut by the usage limit runs again); null when none ended.',
      ),
    outcome: z
      .enum(RUN_STEP_OUTCOMES)
      .describe(
        'done and question (the agent asked) from the stored result; usage_limit, failed, timed_out and cancelled for the step the Run ended in; working while a worker runs it; waiting while the Run is queued for a worker to run it again; not_recorded when it ended before it was stored.',
      ),
    usage: runUsageResponseSchema
      .nullable()
      .describe(
        'The Token usage of the Run step and its Estimated cost; null when the step has no stored row or the Run does not record usage; not complete when the step reported no figures.',
      ),
  })
  .meta({ id: 'RunStepSummary' });

export const runResponseSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    provider: runProviderSchema,
    agent: runAgentResponseSchema,
    /** Single-Run answers only; a Run started with an agent has one Phase. */
    phases: z.array(runPhaseResponseSchema).optional(),
    /** Single-Run answers only: the Run steps, oldest first, bounded by the Run's step limit. */
    runSteps: z.array(runStepSummarySchema).optional(),
    /** Single-Run answers only. */
    stepBudget: z
      .int()
      .min(1)
      .optional()
      .describe('The highest Run step number the Run may still take; a Workflow total bounds it.'),
    workflowName: z
      .string()
      .nullable()
      .describe('The name of the Workflow the Run started with; null for a Run with an agent.'),
    /** Single-Run answers only. */
    workflow: runWorkflowResponseSchema
      .nullable()
      .optional()
      .describe('The Workflow as the Run recorded it; null for a Run started with an agent.'),
    /** Single-Run answers only. */
    mcpServers: z
      .array(
        z
          .object({
            name: z.string().describe('The name the server is registered under.'),
            reachable: z
              .boolean()
              .nullable()
              .describe('Whether the server answered in the last step; null when not known yet.'),
            hasToken: z
              .boolean()
              .describe('Whether the server had a token when the Run took it; never the token.'),
          })
          .meta({ id: 'RunMcpServer' }),
      )
      .optional()
      .describe('The MCP servers the Run had when it started or was last followed up.'),
    issue: z
      .object({
        number: z.int().min(1).describe("The Issue's number in the Project's repository."),
        title: z.string().describe("The Issue's title as it was when the Run started; redacted."),
        url: z.string().describe("The Issue's page on the Git host."),
        comments: z
          .object({
            count: z
              .int()
              .min(0)
              .describe('How many comments of the Issue the operator added to the Task.'),
            authors: z
              .array(z.string())
              .describe('The distinct logins of their authors; untrusted text, redacted.'),
          })
          .meta({ id: 'RunIssueComments' }),
      })
      .meta({ id: 'RunIssue' })
      .nullable()
      .optional()
      .describe('The GitHub Issue the Task was taken from; null for a Run started without one.'),
    /** Single-Run answers only. */
    sendBacks: z
      .object({
        used: z.int().min(0).describe('The send-backs the Run used since it started its Workflow.'),
        limit: z.int().min(0).max(2).describe('The most send-backs the Workflow allows, 0 to 2.'),
      })
      .nullable()
      .optional()
      .describe(
        'How often review findings went back to the work Phase; null for a Run with an agent.',
      ),
    reviewNotPassed: z
      .boolean()
      .describe('A review Phase asked for changes: the Workflow ended as "review not passed".'),
    task: z.string(),
    state: runStateSchema,
    startCommit: z.string(),
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().optional(),
    finishedAt: z.iso.datetime().optional(),
    failure: z.object({ code: runFailureCodeSchema, detail: z.string() }).optional(),
    runBranch: z.string().optional(),
    /**
     * `pushed`: the commit is on the remote Run branch; otherwise it exists only in the Working
     * copy. Absent on every commit when the pushed commit is not among the listed ones: which are
     * pushed is unknown.
     */
    commits: z
      .array(z.object({ id: z.string(), subject: z.string(), pushed: z.boolean().optional() }))
      .optional(),
    hasUncommittedChanges: z.boolean().optional(),
    environmentFileSupplied: z.boolean(),
    limits: z
      .object({
        stepMinutes: z.int().min(1),
        maxSteps: z.int().min(1),
        waitingDays: z.int().min(1),
        maxTotalSteps: z.int().min(1),
      })
      .meta({ id: 'RunLimits' }),
    steps: z
      .object({ used: z.int().min(0), usedInPart: z.int().min(0) })
      .meta({ id: 'RunStepTotals' }),
    followUps: z.int().min(0),
    /** Single-Run answers only (`GET /api/runs/:runId` and the Follow-up command). */
    followUp: z
      .object({
        allowed: z.boolean(),
        reason: followUpRefusalSchema.optional(),
        openUntil: z.iso.datetime().optional(),
        removalPending: z.literal(true).optional(),
      })
      .meta({ id: 'RunFollowUpEligibility' })
      .optional(),
    /** Whether Studio can merge or close the pull request; single-Run answers only. */
    merge: mergeAvailabilitySchema.meta({ id: 'RunMergeAvailability' }).optional(),
    /** The branch the pull request merges into; single-Run answers only. */
    integrationBranch: z.string().optional(),
    /** The newest Merge approval of the Run, whatever came of it; single-Run answers only. */
    latestMergeApproval: mergeApprovalResponseSchema.optional(),
    /** The Project's Preview for the merged commit, once the latest approval was carried out; single-Run answers only. */
    previewAfterMerge: previewAfterMergeSchema.meta({ id: 'RunPreviewAfterMerge' }).optional(),
    cancelRequestedAt: z.iso.datetime().optional(),
    cancellation: z.object({ by: runCancelledBySchema, reason: z.string() }).optional(),
    delivery: runDeliverySchema.optional(),
    pullRequest: z
      .object({
        url: z.url(),
        number: z.int().positive(),
        state: pullRequestStateSchema.optional(),
        behindBy: z.int().min(0).optional(),
        aheadBy: z.int().min(0).optional(),
        mergeable: z.boolean().optional(),
        refreshedAt: z.iso.datetime().optional(),
        refreshError: z.string().optional(),
        retryAt: z.iso.datetime().optional(),
        refreshing: z.literal(true).optional(),
        checks: z
          .array(
            z
              .object({
                name: z.string(),
                state: pullRequestCheckStateSchema,
                durationSeconds: z.int().min(0).optional(),
                url: z.url(),
              })
              .meta({ id: 'RunPullRequestCheck' }),
          )
          .optional(),
        checksCommit: z.string().optional(),
        checksUnavailable: z.literal(true).optional(),
        /**
         * True when the checks belong to another commit than the Run's latest pushed one: someone
         * else pushed.
         */
        checksOtherCommit: z.literal(true).optional(),
        ...pullRequestClosureSchema.shape,
        failingChecksPreparation: z
          .object({
            state: failingChecksPreparationSchema,
            error: z.string().optional(),
          })
          .meta({ id: 'FailingChecksPreparation' })
          .optional(),
      })
      .meta({ id: 'RunPullRequest' })
      .optional(),
    deliveryRetryRequested: z.literal(true).optional(),
    resumable: z.literal(true).optional(),
    failingChecks: z.array(z.string()).optional(),
    question: runQuestionResponseSchema.optional(),
    waiting: runWaitingResponseSchema
      .optional()
      .describe('Only while the Run is waiting_for_operator: for an answer, or at a Checkpoint.'),
    /**
     * Everything the agent wrote is plain text. Single-Run answers only; lists leave it and
     * `question` out.
     */
    messages: z.array(runMessageResponseSchema).optional(),
    usage: runUsageResponseSchema
      .nullable()
      .describe('The Run steps added up; null for a Run started before Token usage was recorded.'),
  })
  .meta({ id: 'Run' });

export class RunResponseDto extends createZodDto(runResponseSchema) {}

/** A row of a list has the Issue's number and link only; the title is for the Run's own page. */
export const runListItemSchema = runResponseSchema
  .extend({
    issue: z
      .object({
        number: z.int().min(1).describe("The Issue's number in the Project's repository."),
        url: z.string().describe("The Issue's page on the Git host."),
      })
      .meta({ id: 'RunListIssue' })
      .nullable()
      .optional()
      .describe('The GitHub Issue the Task was taken from; null for a Run started without one.'),
  })
  .meta({ id: 'RunListItem' });

export const runListResponseSchema = z.array(runListItemSchema).meta({ id: 'RunList' });

export class RunListResponseDto extends createZodDto(runListResponseSchema) {}

export type RunResponse = z.infer<typeof runResponseSchema>;

/** What a single-Run answer adds to the Run itself. */
export interface RunAnswerExtras {
  followUp?: (
    { allowed: true } | { allowed: false; reason: z.infer<typeof followUpRefusalSchema> }
  ) & { openUntil?: Date; removalPending?: true };
  merge?: z.infer<typeof mergeAvailabilitySchema>;
  latestMergeApproval?: MergeApprovalView | null;
  integrationBranch?: string;
  previewAfterMerge?: PreviewAfterMerge | null;
  runSteps?: readonly GetRunStep[];
  stepBudget?: number;
}

export function toRunResponse(
  run: {
    id: string;
    projectId: string;
    provider: z.infer<typeof runProviderSchema>;
    agent: {
      name: string;
      source: 'built_in' | 'definitions';
      commit: string | null;
      provider: z.infer<typeof runProviderSchema>;
      model: string;
      instructions: string;
      skills: readonly string[];
    };
    workflow: {
      name: string;
      commit: string;
      items: readonly (
        | { id: string; kind: 'work' | 'review'; agent: string; instructions?: string }
        | { id: string; kind: 'checkpoint'; text: string }
      )[];
    } | null;
    mcpServers: readonly { name: string; reachable: boolean | null; hasToken: boolean }[];
    issue?: {
      number: number;
      title: string;
      url: string;
      comments: { count: number; authors: readonly string[] };
    } | null;
    sendBack: { used: number; limit: number } | null;
    reviewNotPassed: boolean;
    phases: readonly {
      position: number;
      itemId: string | null;
      kind: 'work' | 'review';
      state: z.infer<typeof runPhaseStateSchema>;
      verdict: z.infer<typeof runPhaseVerdictSchema> | null;
      findings: readonly { text: string; file?: string; line?: number }[];
      summary: string | null;
      checkpointComment: string | null;
      /** The rounds before the current one; the current round's result is above. */
      rounds: readonly {
        round: number;
        summary: string | null;
        verdict: z.infer<typeof runPhaseVerdictSchema> | null;
        findings: readonly { text: string; file?: string; line?: number }[];
      }[];
      agent: {
        name: string;
        source: 'built_in' | 'definitions';
        commit: string | null;
        provider: z.infer<typeof runProviderSchema>;
        model: string;
        skills: readonly string[];
      };
      stepsUsed: number;
    }[];
    task: string;
    state: z.infer<typeof runStateSchema>;
    startCommit: string;
    createdAt: Date;
    startedAt: Date | null;
    finishedAt: Date | null;
    failure: { code: z.infer<typeof runFailureCodeSchema>; detail: string } | null;
    workingCopy: {
      runBranch: string;
      commits: readonly { id: string; subject: string }[];
      hasUncommittedChanges: boolean;
    } | null;
    environmentFileSupplied: boolean;
    limits: { stepMinutes: number; maxSteps: number; waitingDays: number; maxTotalSteps: number };
    stepCount: number;
    stepsInPart: number;
    followUpCount: number;
    commitsPushed: readonly boolean[] | null;
    cancelRequestedAt: Date | null;
    cancellation: { by: z.infer<typeof runCancelledBySchema>; reason: string } | null;
    delivery: z.infer<typeof runDeliverySchema> | null;
    pullRequest: { url: string; number: number } | null;
    deliveryRequested: boolean;
    pullRequestStatus: {
      state: z.infer<typeof pullRequestStateSchema> | null;
      behindBy: number | null;
      aheadBy: number | null;
      mergeable: boolean | null;
      refreshedAt: Date | null;
      refreshError: string | null;
      retryAt: Date | null;
      refresh: 'refreshing' | 'no_worker' | 'idle';
      checks:
        | (
            | { unavailable: true }
            | {
                unavailable?: false;
                commit: string;
                checks: {
                  name: string;
                  state: z.infer<typeof pullRequestCheckStateSchema>;
                  durationSeconds?: number;
                  url: string;
                }[];
              }
          )
        | null;
      checksOnOtherCommit: boolean;
      preparation: 'preparing' | 'no_worker' | 'failed' | 'ready' | null;
      prepareError: string | null;
      closedFromStudioAt: Date | null;
      runBranchDeletedAt: Date | null;
      runBranchDeletionFailure: string | null;
    };
    failingChecks: readonly string[];
    resumable: boolean;
    question: { text: string; options?: string[]; recommendation?: string } | null;
    waiting: RunWaiting | null;
    usage: z.infer<typeof runUsageResponseSchema> | null;
    /** One per Phase, in order. */
    phaseUsage: readonly PhaseUsageView[];
    messages: (
      | {
          kind: 'question';
          question: { text: string; options?: string[]; recommendation?: string };
          at: Date;
        }
      | { kind: 'answer'; text: string; at: Date }
      | {
          kind: 'follow_up';
          text: string;
          at: Date;
          source?: z.infer<typeof followUpSourceSchema>;
          sourceComments?: { count: number; authors: string[] };
          findings?: { items: readonly unknown[] };
          mergedCommit?: string;
        }
      | {
          kind: 'part_end';
          state: 'succeeded' | 'failed' | 'cancelled' | 'timed_out';
          failureCode: z.infer<typeof runFailureCodeSchema> | null;
          delivery: z.infer<typeof runDeliverySchema> | null;
          detail: string;
          at: Date;
        }
    )[];
  },
  extras: RunAnswerExtras = {},
): RunResponse {
  const {
    followUp,
    merge,
    latestMergeApproval,
    integrationBranch,
    previewAfterMerge,
    runSteps,
    stepBudget,
  } = extras;
  return {
    id: run.id,
    projectId: run.projectId,
    provider: run.provider,
    agent: {
      name: run.agent.name,
      source: run.agent.source,
      commit: run.agent.commit,
      provider: run.agent.provider,
      model: run.agent.model,
      skills: [...run.agent.skills],
      instructions: run.agent.instructions,
    },
    workflowName: run.workflow?.name ?? null,
    workflow:
      run.workflow === null
        ? null
        : {
            name: run.workflow.name,
            commit: run.workflow.commit,
            items: run.workflow.items.map((item) => ({ ...item })),
          },
    mcpServers: run.mcpServers.map(({ name, reachable, hasToken }) => ({
      name,
      reachable,
      hasToken,
    })),
    issue:
      run.issue == null
        ? null
        : {
            ...run.issue,
            comments: {
              count: run.issue.comments.count,
              authors: [...run.issue.comments.authors],
            },
          },
    sendBacks: run.sendBack === null ? null : { ...run.sendBack },
    reviewNotPassed: run.reviewNotPassed,
    phases: run.phases.map((phase) => {
      const used = run.phaseUsage[phase.position];
      const current = (phase.rounds.at(-1)?.round ?? 0) + 1;
      const roundUsage = (round: number) =>
        used?.currentRounds.find((candidate) => candidate.round === round)?.usage ?? null;
      return {
        position: phase.position,
        itemId: phase.itemId,
        kind: phase.kind,
        state: phase.state,
        verdict: phase.verdict,
        findings: phase.findings.map((finding) => ({ ...finding })),
        summary: phase.summary,
        checkpointComment: phase.checkpointComment,
        rounds: [
          ...phase.rounds.map((round) => ({
            ...round,
            findings: round.findings.map((finding) => ({ ...finding })),
            usage: roundUsage(round.round),
          })),
          // The current round counts once the Phase has a result in it, or, after a send-back,
          // once it has a stored Run step.
          ...(phase.summary !== null ||
          phase.verdict !== null ||
          (phase.rounds.length > 0 && roundUsage(current) !== null)
            ? [
                {
                  round: current,
                  summary: phase.summary,
                  verdict: phase.verdict,
                  findings: phase.findings.map((finding) => ({ ...finding })),
                  usage: roundUsage(current),
                },
              ]
            : []),
        ],
        agent: {
          name: phase.agent.name,
          source: phase.agent.source,
          commit: phase.agent.commit,
          provider: phase.agent.provider,
          model: phase.agent.model,
          skills: [...phase.agent.skills],
        },
        stepsUsed: phase.stepsUsed,
        usage: used?.usage ?? null,
        parts: (used?.parts ?? []).map((part) => ({
          ...part,
          rounds: part.rounds.map((round) => ({ ...round })),
        })),
      };
    }),
    task: run.task,
    state: run.state,
    startCommit: run.startCommit,
    createdAt: run.createdAt.toISOString(),
    environmentFileSupplied: run.environmentFileSupplied,
    ...(run.startedAt ? { startedAt: run.startedAt.toISOString() } : {}),
    ...(run.finishedAt ? { finishedAt: run.finishedAt.toISOString() } : {}),
    ...(run.failure ? { failure: { code: run.failure.code, detail: run.failure.detail } } : {}),
    ...(run.workingCopy
      ? {
          runBranch: run.workingCopy.runBranch,
          commits: run.workingCopy.commits.map(({ id, subject }, index) => ({
            id,
            subject,
            ...(run.commitsPushed ? { pushed: run.commitsPushed[index] } : {}),
          })),
          hasUncommittedChanges: run.workingCopy.hasUncommittedChanges,
        }
      : {}),
    limits: {
      stepMinutes: run.limits.stepMinutes,
      maxSteps: run.limits.maxSteps,
      waitingDays: run.limits.waitingDays,
      maxTotalSteps: run.limits.maxTotalSteps,
    },
    steps: {
      used: run.stepCount,
      usedInPart: run.stepsInPart,
    },
    followUps: run.followUpCount,
    ...(followUp
      ? {
          followUp: {
            ...(followUp.allowed ? { allowed: true } : { allowed: false, reason: followUp.reason }),
            ...(followUp.openUntil ? { openUntil: followUp.openUntil.toISOString() } : {}),
            ...(followUp.removalPending ? { removalPending: true as const } : {}),
          },
        }
      : {}),
    ...(merge ? { merge } : {}),
    ...(integrationBranch ? { integrationBranch } : {}),
    ...(latestMergeApproval
      ? { latestMergeApproval: toMergeApprovalResponse(latestMergeApproval) }
      : {}),
    ...(previewAfterMerge ? { previewAfterMerge } : {}),
    ...(runSteps
      ? {
          runSteps: runSteps.map((step) => ({
            index: step.index,
            ...(step.phase === undefined ? {} : { phase: step.phase }),
            ...(step.round === undefined ? {} : { round: step.round }),
            ...(step.part === undefined ? {} : { part: step.part }),
            startedAt: step.startedAt?.toISOString() ?? null,
            finishedAt: step.finishedAt?.toISOString() ?? null,
            durationMs: step.durationMs,
            outcome: step.outcome,
            usage: step.usage === null ? null : { ...step.usage },
          })),
        }
      : {}),
    ...(stepBudget === undefined ? {} : { stepBudget }),
    ...(run.cancelRequestedAt ? { cancelRequestedAt: run.cancelRequestedAt.toISOString() } : {}),
    ...(run.cancellation
      ? { cancellation: { by: run.cancellation.by, reason: run.cancellation.reason } }
      : {}),
    ...(run.delivery ? { delivery: run.delivery } : {}),
    ...(run.pullRequest
      ? {
          pullRequest: toPullRequestResponse(run.pullRequest, run.pullRequestStatus),
        }
      : {}),
    ...(run.deliveryRequested ? { deliveryRetryRequested: true as const } : {}),
    ...(run.resumable ? { resumable: true as const } : {}),
    ...(run.failingChecks.length > 0 ? { failingChecks: [...run.failingChecks] } : {}),
    ...(run.waiting
      ? {
          waiting:
            run.waiting.reason === 'question'
              ? { reason: 'question' as const }
              : {
                  reason: 'checkpoint' as const,
                  checkpoint: { id: run.waiting.checkpoint.id, text: run.waiting.checkpoint.text },
                },
        }
      : {}),
    ...(run.question
      ? {
          question: {
            text: run.question.text,
            ...(run.question.options ? { options: [...run.question.options] } : {}),
            ...(run.question.recommendation === undefined
              ? {}
              : { recommendation: run.question.recommendation }),
          },
        }
      : {}),
    usage: run.usage === null ? null : { ...run.usage },
    messages: [
      { role: 'operator', kind: 'task', text: run.task, at: run.createdAt.toISOString() },
      ...run.messages.map((message) =>
        message.kind === 'part_end'
          ? {
              role: 'studio' as const,
              kind: 'part_end' as const,
              text: message.detail,
              end: {
                state: message.state,
                ...(message.failureCode ? { failureCode: message.failureCode } : {}),
                ...(message.delivery ? { delivery: message.delivery } : {}),
              },
              at: message.at.toISOString(),
            }
          : message.kind === 'question'
            ? {
                role: 'agent' as const,
                kind: 'question' as const,
                text: message.question.text,
                ...(message.question.options ? { options: [...message.question.options] } : {}),
                ...(message.question.recommendation === undefined
                  ? {}
                  : { recommendation: message.question.recommendation }),
                at: message.at.toISOString(),
              }
            : {
                role: 'operator' as const,
                kind: message.kind,
                text: message.text,
                ...(message.kind === 'follow_up' && message.source !== undefined
                  ? {
                      source: message.source,
                      ...(message.mergedCommit === undefined
                        ? {}
                        : { mergedCommit: message.mergedCommit }),
                    }
                  : {}),
                ...(message.kind === 'follow_up' && message.sourceComments !== undefined
                  ? {
                      sourceCount: message.sourceComments.count,
                      sourceAuthors: [...message.sourceComments.authors],
                    }
                  : {}),
                ...(message.kind === 'follow_up' && message.findings !== undefined
                  ? { findingsHanded: message.findings.items.length }
                  : {}),
                at: message.at.toISOString(),
              },
      ),
    ],
  };
}

export const NO_WORKER_FOR_REFRESH =
  'The agent worker is not connected, so the pull request state could not be refreshed.';

const NO_WORKER_FOR_PREPARATION =
  'The agent worker is not connected, so the logs of the failing checks could not be read.';

function toPullRequestResponse(
  pullRequest: { url: string; number: number },
  status: Parameters<typeof toRunResponse>[0]['pullRequestStatus'],
): NonNullable<RunResponse['pullRequest']> {
  const error =
    status.refreshError ?? (status.refresh === 'no_worker' ? NO_WORKER_FOR_REFRESH : null);
  return {
    url: pullRequest.url,
    number: pullRequest.number,
    ...(status.state ? { state: status.state } : {}),
    ...(status.behindBy === null ? {} : { behindBy: status.behindBy }),
    ...(status.aheadBy === null ? {} : { aheadBy: status.aheadBy }),
    ...(status.mergeable === null ? {} : { mergeable: status.mergeable }),
    ...(status.refreshedAt ? { refreshedAt: status.refreshedAt.toISOString() } : {}),
    ...(error ? { refreshError: error } : {}),
    ...(status.retryAt ? { retryAt: status.retryAt.toISOString() } : {}),
    ...(status.refresh === 'refreshing' ? { refreshing: true as const } : {}),
    ...checksResponse(status),
    ...preparationResponse(status),
    ...closureResponse(status),
  };
}

export function closureResponse(status: {
  closedFromStudioAt: Date | null;
  runBranchDeletedAt: Date | null;
  runBranchDeletionFailure: string | null;
}) {
  return {
    ...(status.closedFromStudioAt
      ? { closedFromStudioAt: status.closedFromStudioAt.toISOString() }
      : {}),
    ...(status.runBranchDeletedAt
      ? { runBranchDeletedAt: status.runBranchDeletedAt.toISOString() }
      : {}),
    ...(status.runBranchDeletionFailure
      ? { runBranchDeletionFailure: status.runBranchDeletionFailure }
      : {}),
  };
}

function checksResponse(status: Parameters<typeof toRunResponse>[0]['pullRequestStatus']) {
  const { checks } = status;
  if (checks === null) return {};
  if (checks.unavailable) return { checksUnavailable: true as const };
  return {
    checksCommit: checks.commit,
    checks: checks.checks.map(({ name, state, durationSeconds, url }) => ({
      name,
      state,
      ...(durationSeconds === undefined ? {} : { durationSeconds }),
      url,
    })),
    ...(status.checksOnOtherCommit ? { checksOtherCommit: true as const } : {}),
  };
}

function preparationResponse(status: Parameters<typeof toRunResponse>[0]['pullRequestStatus']) {
  switch (status.preparation) {
    case null:
      return {};
    case 'preparing':
    case 'ready':
      return { failingChecksPreparation: { state: status.preparation } };
    case 'no_worker':
      return {
        failingChecksPreparation: { state: 'failed' as const, error: NO_WORKER_FOR_PREPARATION },
      };
    case 'failed':
      return {
        failingChecksPreparation: {
          state: 'failed' as const,
          error: status.prepareError!,
        },
      };
  }
}

export function toRunListItem(
  run: Parameters<typeof toRunResponse>[0],
): z.infer<typeof runListItemSchema> {
  const {
    messages: _messages,
    question: _question,
    phases: _phases,
    runSteps: _runSteps,
    stepBudget: _stepBudget,
    workflow: _workflow,
    mcpServers: _mcpServers,
    sendBacks: _sendBacks,
    ...item
  } = toRunResponse(run);
  void _messages;
  void _question;
  void _phases;
  void _runSteps;
  void _stepBudget;
  void _workflow;
  void _mcpServers;
  void _sendBacks;
  const { instructions: _instructions, ...agent } = item.agent;
  void _instructions;
  // A row has the number and the link only; the title is for the Run's own page.
  const issue = item.issue == null ? null : { number: item.issue.number, url: item.issue.url };
  return { ...item, agent, issue };
}
