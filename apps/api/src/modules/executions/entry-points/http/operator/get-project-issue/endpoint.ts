import { Controller, Get, HttpStatus, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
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
  ProjectIssueResponseDto,
  toProjectIssueResponse,
} from '../../shared/project-issues-response.js';
import {
  EXECUTIONS_PROBLEM_TYPES,
  issuesNotAvailable,
  projectNotFound,
} from '../../shared/problems.js';

/** The largest number a PostgreSQL integer holds. */
const NUMBER_MAX = 2_147_483_647;

const numberSchema = z
  .string()
  .regex(/^[1-9][0-9]{0,9}$/, { error: 'Use a positive whole number.' })
  .transform(Number)
  .pipe(z.number().max(NUMBER_MAX, { error: 'Use a number up to 2147483647.' }));

@ApiTags('runs')
@Controller('projects')
export class GetProjectIssueEndpoint {
  constructor(private readonly handler: ReadProjectIssuesHandler) {}

  @Get(':id/issues/:number')
  @ApiOperation({ operationId: 'getProjectIssue' })
  @ZodResponse({ status: 200, type: ProjectIssueResponseDto })
  @ApiProblemResponses({
    404: `Unknown project (${EXECUTIONS_PROBLEM_TYPES.projectNotFound})`,
    409: `The project has no repository on GitHub whose Issues can be read, or is the definitions Repository (${EXECUTIONS_PROBLEM_TYPES.issuesNotAvailable}; reason: no_repository, not_github or definitions)`,
    422: 'The number is not a positive whole number up to 2147483647',
  })
  async get(@Param('id') projectId: string, @Param('number') rawNumber: string) {
    const parsed = numberSchema.safeParse(rawNumber);
    if (!parsed.success) {
      throw new FieldProblemException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The request is invalid.',
        zodFieldErrors(parsed.error).map((problem) => ({ ...problem, path: 'number' })),
      );
    }
    try {
      return toProjectIssueResponse(
        await this.handler.execute({ projectId, kind: 'issue', number: parsed.data }),
      );
    } catch (error) {
      if (error instanceof RunProjectNotFoundError) throw projectNotFound();
      if (error instanceof ProjectIssuesNotAvailableError) throw issuesNotAvailable(error);
      throw error;
    }
  }
}
