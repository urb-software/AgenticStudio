import { ISSUE_COMMENTS_MAX, RUN_AGENT_NAME_MAX_LENGTH } from '@agentic-studio/contracts';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PROVIDERS } from '../../../../domain/value-objects/provider.js';
import { TASK_MAX_LENGTH } from '../../../../domain/value-objects/task.js';

/**
 * Counted in UTF-16 code units; PostgreSQL VARCHAR(20000) counts characters, so a
 * valid Task always fits.
 */
export const startRunRequestSchema = z
  .strictObject({
    task: z
      .string()
      .trim()
      .min(1, { error: 'Enter a task.' })
      .max(TASK_MAX_LENGTH, { error: `Use at most ${TASK_MAX_LENGTH} characters.` }),
    agent: z
      .string()
      .min(1)
      .max(RUN_AGENT_NAME_MAX_LENGTH)
      .optional()
      .describe('The agent to start with, by name. Absent: the Default agent of `provider`.'),
    workflow: z
      .string()
      .min(1)
      .max(RUN_AGENT_NAME_MAX_LENGTH)
      .optional()
      .describe(
        'The Workflow to start with, by name, in place of an agent. With neither an agent, a ' +
          "Workflow nor a provider, the project's default is started.",
      ),
    issue: z
      .strictObject({
        number: z.int().min(1).max(2_147_483_647),
        commentIds: z
          .array(z.string().regex(/^[0-9]{1,20}$/, { error: 'Use the id of a comment.' }))
          .max(ISSUE_COMMENTS_MAX, { error: `Choose at most ${ISSUE_COMMENTS_MAX} comments.` })
          .refine((ids) => new Set(ids).size === ids.length, {
            error: 'Choose each comment once.',
          })
          .optional()
          .describe(
            'The ids of the Issue comments the operator added to the Task. Each must be among ' +
              'the comments Studio read from the Issue. Studio records how many and by whom, ' +
              'never the text.',
          ),
      })
      .optional()
      .describe(
        'The GitHub Issue the Task was taken from: its number. Studio records the title and link ' +
          'from what an agent worker read for this Project within the last hour; the Task stays ' +
          "the operator's text.",
      ),
    provider: z
      .enum(PROVIDERS)
      .optional()
      .describe(
        'Alone, it means the Default agent of this Provider. With an `agent`, it must be the ' +
          "agent's Provider.",
      ),
  })
  .refine((request) => request.agent === undefined || request.workflow === undefined, {
    path: ['workflow'],
    message: 'Name an agent or a Workflow, not both.',
  })
  .refine((request) => request.workflow === undefined || request.provider === undefined, {
    path: ['provider'],
    message: 'A Workflow names its own providers.',
  })
  .meta({ id: 'StartRunRequest' });

export class StartRunRequestDto extends createZodDto(startRunRequestSchema) {}

export const startRunResponseSchema = z
  .strictObject({
    id: z.uuid(),
  })
  .meta({ id: 'StartRunResponse' });

export class StartRunResponseDto extends createZodDto(startRunResponseSchema) {}
