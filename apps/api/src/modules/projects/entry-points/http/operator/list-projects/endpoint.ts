import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiTokenRoute } from '../../../../../../platform/auth/api-token-route.js';
import { CallerReach } from '../../../../../../platform/auth/caller-reach.js';
import type { Reach } from '../../../../../../platform/auth/reach.js';
import { toProjectResponse } from '../../shared/project-response.js';
import { ListProjectsHandler } from '../../../../application/features/list-projects/handler.js';
import { ProjectListResponseDto } from './schema.js';

@ApiTags('projects')
@Controller('projects')
export class ListProjectsEndpoint {
  constructor(private readonly handler: ListProjectsHandler) {}

  /** Open to a `read` API token, which lists only the Projects in its reach. */
  @Get()
  @ApiTokenRoute('read')
  @ApiOperation({ operationId: 'listProjects' })
  @ZodResponse({ status: 200, type: ProjectListResponseDto })
  async list(@CallerReach() reach: Reach) {
    const projects = await this.handler.execute();
    return { items: projects.filter((project) => reach.allows(project.id)).map(toProjectResponse) };
  }
}
