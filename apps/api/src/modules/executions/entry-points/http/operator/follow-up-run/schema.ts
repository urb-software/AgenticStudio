import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { followUpSourceSchema } from '../../shared/run-response.js';
import { ReviewComment } from '../../../../domain/value-objects/review-comment.js';
import { RunConversation } from '../../../../domain/value-objects/run-conversation.js';

export const followUpRunRequestSchema = z
  .strictObject({
    text: z
      .string()
      .trim()
      .max(RunConversation.FOLLOW_UP_MAX_LENGTH, {
        error: `Use at most ${RunConversation.FOLLOW_UP_MAX_LENGTH} characters.`,
      }),
    includeOpenFindings: z
      .boolean()
      .optional()
      .describe(
        'Whether the Follow-up hands the open findings of the review that did not pass (the last ' +
          'review as stored) to the work Phase. Absent means true for a Run whose review did not ' +
          'pass, false for any other; true for a Run without open findings is refused. The text ' +
          'may be empty only when they go along.',
      ),
    source: followUpSourceSchema.optional(),
    reviewCommentIds: z
      .array(z.string().min(1).max(40))
      .min(1)
      .max(ReviewComment.SET_MAX)
      .optional(),
  })
  .refine((body) => (body.source === 'review_comments') === (body.reviewCommentIds !== undefined), {
    path: ['reviewCommentIds'],
    error: 'Name the selected review comments with the source review_comments, and only then.',
  })
  .refine((body) => body.source !== 'bring_up_to_date' || body.text !== '', {
    path: ['text'],
    error: 'Enter a Follow-up.',
  })
  .meta({ id: 'FollowUpRunRequest' });

export class FollowUpRunRequestDto extends createZodDto(followUpRunRequestSchema) {}
