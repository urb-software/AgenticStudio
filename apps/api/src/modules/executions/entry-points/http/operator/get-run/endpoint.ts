import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiTokenRoute } from '../../../../../../platform/auth/api-token-route.js';
import { CallerReach } from '../../../../../../platform/auth/caller-reach.js';
import type { Reach } from '../../../../../../platform/auth/reach.js';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { EXECUTIONS_PROBLEM_TYPES, runNotFound } from '../../shared/problems.js';
import { RunResponseDto, toRunResponse } from '../../shared/run-response.js';
import { GetRunHandler } from '../../../../application/features/get-run/handler.js';
import { RunNotFoundError } from '../../../../domain/errors/run-errors.js';

@ApiTags('runs')
@Controller('runs')
export class GetRunEndpoint {
  constructor(private readonly handler: GetRunHandler) {}

  /** Open to a `read` API token; a Run of a Project outside its reach answers like a missing Run. */
  @Get(':runId')
  @ApiTokenRoute('read')
  @ApiOperation({ operationId: 'getRun' })
  @ZodResponse({ status: 200, type: RunResponseDto })
  @ApiProblemResponses({ 404: `Unknown run (${EXECUTIONS_PROBLEM_TYPES.runNotFound})` })
  async get(@Param('runId') runId: string, @CallerReach() reach: Reach) {
    try {
      const { run, ...extras } = await this.handler.execute({
        reachableProjects: reach.limitToProjects(),
        runId,
      });
      return toRunResponse(run, extras);
    } catch (error) {
      if (error instanceof RunNotFoundError) throw runNotFound();
      throw error;
    }
  }
}
