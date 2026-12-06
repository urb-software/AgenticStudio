import { ISSUE_SEARCH_MAX_LENGTH } from '@agentic-studio/contracts';
import { Controller, Get, HttpStatus, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { z } from 'zod';
import {
  ApiProblemResponses,
  FieldProblemException,
  zodFieldErrors,
} from '../../../../../../platform/http/problem-details.js';
import { ReadProjectIssuesHandler } from '../../../../application/features/read-project-issues/handler.js';
import {
  ProjectIssuesNotAvailableError,
  RunProjectNotFoundError,
} from '../../../../domain/errors/run-errors.js';
import {
  ProjectIssuesResponseDto,
  toProjectIssuesResponse,
} from '../../shared/project-issues-response.js';
import {
  EXECUTIONS_PROBLEM_TYPES,
  issuesNotAvailable,
  projectNotFound,
} from '../../shared/problems.js';

const querySchema = z.strictObject({
  query: z
    .string()
    .trim()
    .max(ISSUE_SEARCH_MAX_LENGTH, { error: `Use at most ${ISSUE_SEARCH_MAX_LENGTH} characters.` })
    .optional(),
  refresh: z.literal('1').optional(),
});

@ApiTags('runs')
@Controller('projects')
export class ListProjectIssuesEndpoint {
  constructor(private readonly handler: ReadProjectIssuesHandler) {}

  @Get(':id/issues')
  @ApiOperation({ operationId: 'listProjectIssues' })
  @ApiQuery({
    name: 'query',
    required: false,
    description:
      'Words to look for in the title; at most 256 characters, trimmed; blank means none.',
  })
  @ApiQuery({
    name: 'refresh',
    required: false,
    description: 'Send 1 to ask again after a failure: a failed answer is then not shown again.',
  })
  @ZodResponse({ status: 200, type: ProjectIssuesResponseDto })
  @ApiProblemResponses({
    404: `Unknown project (${EXECUTIONS_PROBLEM_TYPES.projectNotFound})`,
    409: `The project has no repository on GitHub whose Issues can be read, or is the definitions Repository (${EXECUTIONS_PROBLEM_TYPES.issuesNotAvailable}; reason: no_repository, not_github or definitions)`,
    422: 'The search text is longer than 256 characters',
  })
  async list(@Param('id') projectId: string, @Query() rawQuery: Record<string, unknown>) {
    const parsed = querySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new FieldProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The request is invalid.',
        zodFieldErrors(parsed.error),
      );
    }
    try {
      return toProjectIssuesResponse(
        await this.handler.execute({
          projectId,
          kind: 'issue_list',
          ...(parsed.data.query === undefined ? {} : { search: parsed.data.query }),
          ...(parsed.data.refresh === undefined ? {} : { retry: true }),
        }),
      );
    } catch (error) {
      if (error instanceof RunProjectNotFoundError) throw projectNotFound();
      if (error instanceof ProjectIssuesNotAvailableError) throw issuesNotAvailable(error);
      throw error;
    }
  }
}
