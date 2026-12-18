import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiTokenRoute } from '../../../../../../platform/auth/api-token-route.js';
import { CallerReach } from '../../../../../../platform/auth/caller-reach.js';
import type { Reach } from '../../../../../../platform/auth/reach.js';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { EXECUTIONS_PROBLEM_TYPES, runNotFound } from '../../shared/problems.js';
import { RunEventPageDto, toRunEventResponse } from '../../shared/run-event-response.js';
import { REDACTED } from '../../../../domain/value-objects/log-redaction.js';
import { ListRunEventsHandler } from '../../../../application/features/list-run-events/handler.js';
import { ListRunEventsQueryDto } from './schema.js';
import { RunNotFoundError } from '../../../../domain/errors/run-errors.js';

@ApiTags('runs')
@Controller('runs')
export class ListRunEventsEndpoint {
  constructor(private readonly handler: ListRunEventsHandler) {}

  /** Open to a `read` API token; a Run of a Project outside its reach answers like a missing Run. */
  @Get(':runId/events')
  @ApiTokenRoute('read')
  @ApiOperation({ operationId: 'listRunEvents' })
  @ZodResponse({ status: 200, type: RunEventPageDto })
  @ApiProblemResponses({
    400: 'Invalid after, limit or step',
    404: `Unknown run (${EXECUTIONS_PROBLEM_TYPES.runNotFound})`,
  })
  async list(
    @Param('runId') runId: string,
    @Query() query: ListRunEventsQueryDto,
    @CallerReach() reach: Reach,
  ) {
    try {
      const page = await this.handler.execute({
        reachableProjects: reach.limitToProjects(),
        runId,
        after: query.after,
        limit: query.limit,
        ...(query.step === undefined ? {} : { step: query.step }),
      });
      return {
        events: page.events.map((event) =>
          toRunEventResponse({ ...event, redacted: event.text.includes(REDACTED) }),
        ),
        ...(page.next === undefined ? {} : { next: page.next }),
      };
    } catch (error) {
      if (error instanceof RunNotFoundError) throw runNotFound();
      throw error;
    }
  }
}
