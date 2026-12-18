import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiTokenRoute } from '../../../../../../platform/auth/api-token-route.js';
import { CallerReach } from '../../../../../../platform/auth/caller-reach.js';
import type { Reach } from '../../../../../../platform/auth/reach.js';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import {
  definitionsProject,
  EXECUTIONS_PROBLEM_TYPES,
  projectNotFound,
} from '../../shared/problems.js';
import { parseRunListQuery, RUN_LIST_ISSUE_QUERY } from '../../shared/run-list-query.js';
import { RunListResponseDto, toRunListItem } from '../../shared/run-response.js';
import {
  DefinitionsProjectRunError,
  RunProjectNotFoundError,
} from '../../../../domain/errors/run-errors.js';
import { ListProjectRunsHandler } from '../../../../application/features/list-project-runs/handler.js';

@ApiTags('runs')
@Controller('projects')
export class ListProjectRunsEndpoint {
  constructor(private readonly handler: ListProjectRunsHandler) {}

  /** Open to a `read` API token; a Project outside its reach answers like an unknown one. */
  @Get(':id/runs')
  @ApiTokenRoute('read')
  @ApiOperation({ operationId: 'listProjectRuns' })
  @ApiQuery(RUN_LIST_ISSUE_QUERY)
  @ZodResponse({ status: 200, type: RunListResponseDto })
  @ApiProblemResponses({
    404: `Unknown project (${EXECUTIONS_PROBLEM_TYPES.projectNotFound})`,
    409: `The project is the definitions Repository (${EXECUTIONS_PROBLEM_TYPES.definitionsProject}; refused: run)`,
    422: 'The Issue number is not a whole number from 1 to 2147483647',
  })
  async list(
    @Param('id') projectId: string,
    @Query() rawQuery: Record<string, unknown>,
    @CallerReach() reach: Reach,
  ) {
    const { issue } = parseRunListQuery(rawQuery);
    try {
      return (
        await this.handler.execute({
          reachableProjects: reach.limitToProjects(),
          projectId,
          ...(issue === undefined ? {} : { issue }),
        })
      ).map((run) => toRunListItem(run));
    } catch (error) {
      if (error instanceof RunProjectNotFoundError) throw projectNotFound();
      if (error instanceof DefinitionsProjectRunError) throw definitionsProject();
      throw error;
    }
  }
}
