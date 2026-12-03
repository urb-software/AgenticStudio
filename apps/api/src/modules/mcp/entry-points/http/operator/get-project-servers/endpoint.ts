import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { GetProjectServersHandler } from '../../../../application/features/get-project-servers/handler.js';
import { ProjectNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import { MCP_PROBLEM_TYPES, projectNotFound } from '../../shared/problems.js';
import { ProjectMcpServersResponseDto } from './schema.js';

/** `GET /api/projects/:id/mcp-servers`, behind the global session guard: an operator route only. */
@ApiTags('mcp')
@Controller('projects')
export class GetProjectServersEndpoint {
  constructor(private readonly handler: GetProjectServersHandler) {}

  @Get(':id/mcp-servers')
  @ApiOperation({
    operationId: 'getProjectMcpServers',
    description:
      'The ids of the registered MCP servers switched on for the project. A Run of the project ' +
      'that starts, or is followed up, gets them.',
  })
  @ZodResponse({ status: 200, type: ProjectMcpServersResponseDto })
  @ApiProblemResponses({ 404: `Unknown project (${MCP_PROBLEM_TYPES.projectNotFound})` })
  async get(@Param('id') projectId: string) {
    try {
      const servers = await this.handler.execute({ projectId });
      return { serverIds: servers.map((server) => server.id) };
    } catch (error) {
      if (error instanceof ProjectNotFoundError) throw projectNotFound();
      throw error;
    }
  }
}
