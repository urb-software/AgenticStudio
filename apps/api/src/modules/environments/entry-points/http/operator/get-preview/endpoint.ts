import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiTokenRoute } from '../../../../../../platform/auth/api-token-route.js';
import { CallerReach } from '../../../../../../platform/auth/caller-reach.js';
import type { Reach } from '../../../../../../platform/auth/reach.js';
import { recordReachDenial } from '../../../../../../platform/auth/reach-denials.js';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { GetPreviewHandler } from '../../../../application/features/get-preview/handler.js';
import { ProjectNotFoundError } from '../../../../domain/errors/preview-settings-errors.js';
import { PreviewDto, toPreviewResponse } from '../../shared/preview-response.js';
import { ENVIRONMENTS_PROBLEM_TYPES, projectNotFound } from '../../shared/problems.js';

/**
 * `GET /api/projects/:id/preview`: the operator session, or a `read` API token whose reach holds
 * the Project (any other answers 404, like an unknown one). The other Preview routes are session only.
 */
@ApiTags('environments')
@Controller('projects')
export class GetPreviewEndpoint {
  constructor(private readonly handler: GetPreviewHandler) {}

  @Get(':id/preview')
  @ApiTokenRoute('read')
  @ApiOperation({
    operationId: 'getPreview',
    description:
      "The project's Preview: its settings or `null`, the hostname it will be served at (or why " +
      'there is none), whether the repository is ready to be read, its state, the build that ' +
      'runs, the latest build and whether an environment controller is connected.',
  })
  @ZodResponse({ status: 200, type: PreviewDto })
  @ApiProblemResponses({ 404: `Unknown project (${ENVIRONMENTS_PROBLEM_TYPES.projectNotFound})` })
  async get(@Param('id') id: string, @CallerReach() reach: Reach) {
    if (!reach.allows(id)) {
      recordReachDenial(id);
      throw projectNotFound();
    }
    try {
      return toPreviewResponse(await this.handler.execute({ projectId: id }));
    } catch (error) {
      if (error instanceof ProjectNotFoundError) throw projectNotFound();
      throw error;
    }
  }
}
