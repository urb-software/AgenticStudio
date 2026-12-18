import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiTokenRoute } from '../../../../../../platform/auth/api-token-route.js';
import { CallerReach } from '../../../../../../platform/auth/caller-reach.js';
import type { Reach } from '../../../../../../platform/auth/reach.js';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { parseRunListQuery, RUN_LIST_ISSUE_QUERY } from '../../shared/run-list-query.js';
import { RunListResponseDto, toRunListItem } from '../../shared/run-response.js';
import { ListRunsHandler } from '../../../../application/features/list-runs/handler.js';

@ApiTags('runs')
@Controller('runs')
export class ListRunsEndpoint {
  constructor(private readonly handler: ListRunsHandler) {}

  /** Open to a `read` API token, which lists only the Runs of the Projects in its reach. */
  @Get()
  @ApiTokenRoute('read')
  @ApiOperation({ operationId: 'listRuns' })
  @ApiQuery(RUN_LIST_ISSUE_QUERY)
  @ZodResponse({ status: 200, type: RunListResponseDto })
  @ApiProblemResponses({ 422: 'The Issue number is not a whole number from 1 to 2147483647' })
  async list(@Query() rawQuery: Record<string, unknown>, @CallerReach() reach: Reach) {
    const { issue } = parseRunListQuery(rawQuery);
    return (
      await this.handler.execute({
        reachableProjects: reach.limitToProjects(),
        ...(issue === undefined ? {} : { issue }),
      })
    ).map((run) => toRunListItem(run));
  }
}
