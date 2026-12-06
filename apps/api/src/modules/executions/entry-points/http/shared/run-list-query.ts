import { HttpStatus } from '@nestjs/common';
import { z } from 'zod';
import {
  FieldProblemException,
  zodFieldErrors,
} from '../../../../../platform/http/problem-details.js';

/** The query of the lists of Runs: the one filter there is. */
const runListQuerySchema = z.object({
  issue: z
    .string()
    .regex(/^[1-9]\d{0,9}$/, { error: 'Use a whole number from 1 to 2147483647.' })
    .transform(Number)
    .refine((number) => number <= 2_147_483_647, {
      error: 'Use a whole number from 1 to 2147483647.',
    })
    .optional(),
});

export const RUN_LIST_ISSUE_QUERY = {
  name: 'issue',
  required: false,
  schema: { type: 'string', pattern: '^[1-9][0-9]{0,9}$' },
  description:
    'Only the Runs started from the Issue of this number (a whole number from 1 to 2147483647), exact on the number Studio recorded.',
} as const;

/** A refused value is a 422 that names the field. */
export function parseRunListQuery(raw: Record<string, unknown>): { issue?: number } {
  const parsed = runListQuerySchema.safeParse(raw);
  if (!parsed.success) {
    throw new FieldProblemException(
      HttpStatus.UNPROCESSABLE_ENTITY,
      'The request is invalid.',
      zodFieldErrors(parsed.error),
    );
  }
  return parsed.data.issue === undefined ? {} : { issue: parsed.data.issue };
}
