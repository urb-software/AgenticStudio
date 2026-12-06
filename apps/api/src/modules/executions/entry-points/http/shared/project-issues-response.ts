import {
  ISSUE_COMMENT_AUTHOR_MAX_LENGTH,
  ISSUE_COMMENTS_FAILED_REASON_MAX_LENGTH,
  ISSUE_COMMENTS_MAX,
  ISSUE_LABELS_MAX,
  ISSUES_MAX,
  ISSUE_TITLE_MAX_LENGTH,
} from '@agentic-studio/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import type { ReadProjectIssuesResult } from '../../../application/features/read-project-issues/handler.js';

const stateSchema = z
  .enum(['ready', 'loading', 'failed'])
  .describe(
    'ready: the answer is here; loading: an agent worker has been asked, ask again in a moment; failed: see reason.',
  );

const reasonSchema = z
  .string()
  .optional()
  .describe('Studio\'s own short reason; only when the state is "failed".');

export const projectIssuesResponseSchema = z
  .strictObject({
    state: stateSchema,
    reason: reasonSchema,
    issues: z
      .array(
        z.strictObject({
          number: z.int().min(1),
          title: z.string().max(ISSUE_TITLE_MAX_LENGTH).describe('Untrusted text, redacted.'),
          labels: z.array(z.string()).max(ISSUE_LABELS_MAX).describe('Untrusted text, redacted.'),
          updatedAt: z.iso.datetime(),
        }),
      )
      .max(ISSUES_MAX)
      .describe('The open Issues, newest first, without pull requests; empty unless ready.'),
  })
  .meta({ id: 'ProjectIssuesResponse' });

export class ProjectIssuesResponseDto extends createZodDto(projectIssuesResponseSchema) {}

export const projectIssueResponseSchema = z
  .strictObject({
    state: stateSchema,
    reason: reasonSchema,
    issue: z
      .strictObject({
        number: z.int().min(1),
        title: z.string().describe('Untrusted text, redacted.'),
        body: z.string().describe('Untrusted text, redacted, cut to fit the Task with the title.'),
        bodyCut: z.boolean().describe('The text was longer than the Task allows and was cut.'),
        url: z.string().describe("The Issue's page on the Git host."),
        comments: z
          .array(
            z.strictObject({
              id: z
                .string()
                .regex(/^[0-9]{1,20}$/)
                .describe("The comment's id on the Git host, as digits."),
              author: z
                .string()
                .max(ISSUE_COMMENT_AUTHOR_MAX_LENGTH)
                .describe("The author's login; untrusted text, redacted."),
              createdAt: z.iso.datetime(),
              body: z
                .string()
                .describe('Untrusted text, redacted, at most 8 KiB (UTF-8). Show it as text only.'),
              bodyCut: z.boolean().describe('The text was longer than 8 KiB and was cut.'),
            }),
          )
          .max(ISSUE_COMMENTS_MAX)
          .describe(
            "The Issue's comments, oldest first, without the agent account's own; empty when they could not be read.",
          ),
        commentsCut: z
          .boolean()
          .describe('Older comments were left out: more than a hundred, or more than were read.'),
        commentsFailed: z
          .strictObject({
            reason: z
              .string()
              .max(ISSUE_COMMENTS_FAILED_REASON_MAX_LENGTH)
              .describe("Studio's own short reason."),
          })
          .optional()
          .describe('Present when the comments could not be read; the Issue itself was read.'),
      })
      .nullable()
      .describe('The Issue; null unless ready.'),
  })
  .meta({ id: 'ProjectIssueResponse' });

export class ProjectIssueResponseDto extends createZodDto(projectIssueResponseSchema) {}

export function toProjectIssuesResponse(
  result: ReadProjectIssuesResult,
): z.infer<typeof projectIssuesResponseSchema> {
  if (result.state === 'ready' && 'issues' in result) {
    return {
      state: 'ready',
      issues: result.issues.map((issue) => ({ ...issue, labels: [...issue.labels] })),
    };
  }
  return {
    state: result.state === 'ready' ? 'failed' : result.state,
    ...(result.state === 'failed' ? { reason: result.reason } : {}),
    issues: [],
  };
}

export function toProjectIssueResponse(
  result: ReadProjectIssuesResult,
): z.infer<typeof projectIssueResponseSchema> {
  if (result.state === 'ready' && 'issue' in result) {
    const { comments, commentsFailed, ...issue } = result.issue;
    return {
      state: 'ready',
      issue: {
        ...issue,
        comments: comments.map((comment) => ({ ...comment })),
        ...(commentsFailed === undefined ? {} : { commentsFailed: { ...commentsFailed } }),
      },
    };
  }
  return {
    state: result.state === 'ready' ? 'failed' : result.state,
    ...(result.state === 'failed' ? { reason: result.reason } : {}),
    issue: null,
  };
}
