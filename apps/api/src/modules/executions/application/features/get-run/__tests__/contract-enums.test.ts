import {
  ANSWER_MAX_LENGTH as WORKER_ANSWER_MAX_LENGTH,
  FAILURE_DETAIL_MAX_LENGTH as WORKER_FAILURE_DETAIL_MAX_LENGTH,
  LOOKUP_ERROR_MAX_LENGTH as WORKER_LOOKUP_ERROR_MAX_LENGTH,
  RUN_EVENT_TEXT_MAX_BYTES as WORKER_RUN_EVENT_TEXT_MAX_BYTES,
  FOLLOW_UP_MAX_LENGTH as WORKER_FOLLOW_UP_MAX_LENGTH,
  LOOKUP_KINDS as WORKER_LOOKUP_KINDS,
  PROJECT_LOOKUP_KINDS as WORKER_PROJECT_LOOKUP_KINDS,
  ISSUES_MAX as WORKER_ISSUES_MAX,
  ISSUE_TITLE_MAX_LENGTH as WORKER_ISSUE_TITLE_MAX_LENGTH,
  ISSUE_LABELS_MAX as WORKER_ISSUE_LABELS_MAX,
  ISSUE_LABEL_MAX_LENGTH as WORKER_ISSUE_LABEL_MAX_LENGTH,
  MERGE_UNAVAILABLE_REASONS as CONTRACT_MERGE_UNAVAILABLE_REASONS,
  LOOKUP_CLAIM_MAX as WORKER_LOOKUP_CLAIM_MAX,
  LOOKUP_RETRY_AFTER_MAX_SECONDS as WORKER_LOOKUP_RETRY_AFTER_MAX_SECONDS,
  REVIEW_COMMENT_KINDS as WORKER_REVIEW_COMMENT_KINDS,
  REVIEW_COMMENT_SCOPES as WORKER_REVIEW_COMMENT_SCOPES,
  REVIEW_COMMENT_TEXT_MAX_BYTES as WORKER_REVIEW_COMMENT_TEXT_MAX_BYTES,
  REVIEW_COMMENT_DIFF_CONTEXT_MAX_BYTES as WORKER_REVIEW_COMMENT_DIFF_CONTEXT_MAX_BYTES,
  REVIEW_COMMENTS_MAX as WORKER_REVIEW_COMMENTS_MAX,
  REVIEW_VERDICTS as WORKER_REVIEW_VERDICTS,
  PULL_REQUEST_CHECK_STATES as WORKER_PULL_REQUEST_CHECK_STATES,
  PULL_REQUEST_STATES as WORKER_PULL_REQUEST_STATES,
  RESUME_REASONS as WORKER_RESUME_REASONS,
  RUN_EVENT_KINDS as WORKER_EVENT_KINDS,
  PROVIDERS as WORKER_PROVIDERS,
  RUN_FAILURE_CODES as WORKER_FAILURE_CODES,
  RUN_STATES as WORKER_RUN_STATES,
  TASK_MAX_LENGTH as WORKER_TASK_MAX_LENGTH,
  WORKER_PROBLEM_TYPES,
  WORKER_REPORTED_STATES,
} from '@agentic-studio/contracts';
import { EXECUTIONS_PROBLEM_TYPES } from '../../../../entry-points/http/shared/problems.js';
import { describe, expect, it } from 'vitest';
import { runEventKindSchema } from '../../../../entry-points/http/shared/run-event-response.js';
import {
  reviewCommentResponseSchema,
  reviewCommentsResponseSchema,
} from '../../../../entry-points/http/shared/review-comments-response.js';
import { ReviewComment } from '../../../../domain/value-objects/review-comment.js';
import { MERGE_UNAVAILABLE_REASONS } from '../../../../domain/value-objects/merge-unavailable-reason.js';
import { REVIEW_COMMENT_KINDS } from '../../../../domain/value-objects/review-comment-kind.js';
import { REVIEW_COMMENT_SCOPES } from '../../../../domain/value-objects/review-comment-scope.js';
import { REVIEW_VERDICTS } from '../../../../domain/value-objects/review-verdict.js';
import {
  followUpRefusalSchema,
  followUpSourceSchema,
  pullRequestCheckStateSchema,
  pullRequestStateSchema,
  runCancelledBySchema,
  runDeliverySchema,
  runFailureCodeSchema,
  runProviderSchema,
  runStateSchema,
} from '../../../../entry-points/http/shared/run-response.js';
import { RunConversation } from '../../../../domain/value-objects/run-conversation.js';
import { FOLLOW_UP_REFUSALS } from '../../../../domain/value-objects/follow-up-refusal.js';
import { PROVIDERS } from '../../../../domain/value-objects/provider.js';
import { PULL_REQUEST_CHECK_STATES } from '../../../../domain/value-objects/pull-request-check-state.js';
import { PULL_REQUEST_STATES } from '../../../../domain/value-objects/pull-request-state.js';
import { RESUME_REASONS } from '../../../../domain/value-objects/run-resume.js';
import { RUN_CANCELLED_BY } from '../../../../domain/value-objects/run-cancelled-by.js';
import { RUN_DELIVERIES } from '../../../../domain/value-objects/run-delivery.js';
import { RUN_FAILURE_CODES } from '../../../../domain/value-objects/run-failure-code.js';
import { RunEvent } from '../../../../domain/value-objects/run-event.js';
import { RunFailure } from '../../../../domain/value-objects/run-failure.js';
import { RUN_STATES } from '../../../../domain/value-objects/run-state.js';
import { FOLLOW_UP_SOURCES } from '../../../../domain/value-objects/follow-up-source.js';
import { TASK_MAX_LENGTH } from '../../../../domain/value-objects/task.js';
import { RUN_EVENT_KINDS } from '../../../../domain/value-objects/run-event-kind.js';
import { LookupHandOutRule } from '../../../../domain/value-objects/lookup-hand-out-rule.js';
import { LOOKUP_KINDS } from '../../../../domain/value-objects/lookup-kind.js';
import { IssueList } from '../../../../domain/value-objects/issue-list.js';
import { PROJECT_LOOKUP_KINDS } from '../../../../domain/value-objects/project-lookup-kind.js';
import { LookupFailure } from '../../../../domain/value-objects/lookup-failure.js';

// contracts/http may not import the domain (backend.md §2), and the shared worker protocol
// cannot import the API, so both carry their own lists; this pins them to the domain's.
describe('Run enums of the HTTP contract and the worker protocol', () => {
  it('HTTP: lists exactly the domain states, providers and failure codes', () => {
    expect(runStateSchema.options).toEqual([...RUN_STATES]);
    expect(runProviderSchema.options).toEqual([...PROVIDERS]);
    expect(runFailureCodeSchema.options).toEqual([...RUN_FAILURE_CODES]);
    expect(runCancelledBySchema.options).toEqual([...RUN_CANCELLED_BY]);
    expect(runDeliverySchema.options).toEqual([...RUN_DELIVERIES]);
    expect(followUpRefusalSchema.options).toEqual([...FOLLOW_UP_REFUSALS]);
    expect(pullRequestStateSchema.options).toEqual([...PULL_REQUEST_STATES]);
    expect(pullRequestCheckStateSchema.options).toEqual([...PULL_REQUEST_CHECK_STATES]);
    expect(followUpSourceSchema.options).toEqual([...FOLLOW_UP_SOURCES]);
  });

  it('HTTP and worker protocol: the same Review comment kinds, scopes, verdicts and limits', () => {
    expect(reviewCommentResponseSchema.shape.kind.options).toEqual([...REVIEW_COMMENT_KINDS]);
    expect(reviewCommentResponseSchema.shape.verdict.unwrap().options).toEqual([
      ...REVIEW_VERDICTS,
    ]);
    expect(reviewCommentsResponseSchema.shape.scope.unwrap().options).toEqual([
      ...REVIEW_COMMENT_SCOPES,
    ]);
    expect([...WORKER_REVIEW_COMMENT_KINDS]).toEqual([...REVIEW_COMMENT_KINDS]);
    expect([...WORKER_REVIEW_COMMENT_SCOPES]).toEqual([...REVIEW_COMMENT_SCOPES]);
    expect([...WORKER_REVIEW_VERDICTS]).toEqual([...REVIEW_VERDICTS]);
    expect(WORKER_REVIEW_COMMENTS_MAX).toBe(ReviewComment.SET_MAX);
    expect(WORKER_REVIEW_COMMENT_TEXT_MAX_BYTES).toBe(ReviewComment.TEXT_MAX_BYTES);
    expect(WORKER_REVIEW_COMMENT_DIFF_CONTEXT_MAX_BYTES).toBe(ReviewComment.DIFF_CONTEXT_MAX_BYTES);
  });

  it('HTTP: the same reasons merging is unavailable as the domain', () => {
    expect([...CONTRACT_MERGE_UNAVAILABLE_REASONS]).toEqual([...MERGE_UNAVAILABLE_REASONS]);
  });

  it('worker protocol: the same Pull request check states', () => {
    expect([...WORKER_PULL_REQUEST_CHECK_STATES]).toEqual([...PULL_REQUEST_CHECK_STATES]);
  });

  it('worker protocol: the same pull request states and lookup kinds and limits', () => {
    expect([...WORKER_PULL_REQUEST_STATES]).toEqual([...PULL_REQUEST_STATES]);
    expect([...WORKER_LOOKUP_KINDS]).toEqual([...LOOKUP_KINDS]);
    expect([...WORKER_PROJECT_LOOKUP_KINDS]).toEqual([...PROJECT_LOOKUP_KINDS]);
    expect(WORKER_ISSUES_MAX).toBe(IssueList.MAX);
    expect(WORKER_ISSUE_TITLE_MAX_LENGTH).toBe(IssueList.TITLE_MAX_LENGTH);
    expect(WORKER_ISSUE_LABELS_MAX).toBe(IssueList.LABELS_MAX);
    expect(WORKER_ISSUE_LABEL_MAX_LENGTH).toBe(IssueList.LABEL_MAX_LENGTH);
    expect(WORKER_LOOKUP_CLAIM_MAX).toBe(LookupHandOutRule.CLAIM_MAX);
    expect(WORKER_LOOKUP_RETRY_AFTER_MAX_SECONDS).toBeGreaterThanOrEqual(
      LookupFailure.RETRY_DELAY_MAX_SECONDS,
    );
  });

  it('worker protocol: the same states, providers, failure codes and Task limit', () => {
    expect([...WORKER_RUN_STATES]).toEqual([...RUN_STATES]);
    expect([...WORKER_PROVIDERS]).toEqual([...PROVIDERS]);
    expect([...WORKER_FAILURE_CODES]).toEqual([...RUN_FAILURE_CODES]);
    expect(WORKER_TASK_MAX_LENGTH).toBe(TASK_MAX_LENGTH);
    // The Follow-up and the answer travel in the same payload field.
    expect(WORKER_FOLLOW_UP_MAX_LENGTH).toBe(RunConversation.FOLLOW_UP_MAX_LENGTH);
    expect(WORKER_ANSWER_MAX_LENGTH).toBe(RunConversation.ANSWER_MAX_LENGTH);
    expect(WORKER_FAILURE_DETAIL_MAX_LENGTH).toBe(RunFailure.DETAIL_MAX_LENGTH);
    expect(WORKER_RUN_EVENT_TEXT_MAX_BYTES).toBe(RunEvent.TEXT_MAX_BYTES);
    expect(WORKER_LOOKUP_ERROR_MAX_LENGTH).toBe(LookupFailure.ERROR_MAX_LENGTH);
    expect([...WORKER_RESUME_REASONS]).toEqual([...RESUME_REASONS]);
  });

  it("worker protocol: the problem types the worker acts on are the API's", () => {
    expect(WORKER_PROBLEM_TYPES).toEqual({
      runNotHeld: EXECUTIONS_PROBLEM_TYPES.runNotHeld,
      runNotFound: EXECUTIONS_PROBLEM_TYPES.runNotFound,
      stepLimitReached: EXECUTIONS_PROBLEM_TYPES.stepLimitReached,
      agentFolderUnavailable: EXECUTIONS_PROBLEM_TYPES.agentFolderUnavailable,
      agentFolderInvalid: EXECUTIONS_PROBLEM_TYPES.agentFolderInvalid,
      agentFolderCut: EXECUTIONS_PROBLEM_TYPES.agentFolderCut,
      skillsUnavailable: EXECUTIONS_PROBLEM_TYPES.skillsUnavailable,
      skillsInvalid: EXECUTIONS_PROBLEM_TYPES.skillsInvalid,
    });
  });

  it('worker protocol: a worker reports only domain states', () => {
    expect(WORKER_REPORTED_STATES.every((state) => RUN_STATES.includes(state))).toBe(true);
  });
});

describe('Run event kinds of the HTTP contract and the worker protocol', () => {
  it('lists exactly the domain kinds on both', () => {
    expect(runEventKindSchema.options).toEqual([...RUN_EVENT_KINDS]);
    expect([...WORKER_EVENT_KINDS]).toEqual([...RUN_EVENT_KINDS]);
  });
});
