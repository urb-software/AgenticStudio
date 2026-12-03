import { Body, Controller, HttpCode, HttpStatus, Param, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { GetProjectServersHandler } from '../../../../application/features/get-project-servers/handler.js';
import { SetProjectServersHandler } from '../../../../application/features/set-project-servers/handler.js';
import {
  McpServersUnknownError,
  ProjectNotFoundError,
  TooManyServersChosenError,
} from '../../../../domain/errors/mcp-server-errors.js';
import { ProjectMcpServersResponseDto } from '../get-project-servers/schema.js';
import {
  MCP_PROBLEM_TYPES,
  projectNotFound,
  serverLimitReached,
  serversUnknown,
} from '../../shared/problems.js';
import { SetProjectServersRequestDto } from './schema.js';

/**
 * `PUT /api/projects/:id/mcp-servers`, behind the global session and mutation Origin guards: an
 * operator route only.
 */
@ApiTags('mcp')
@Controller('projects')
export class SetProjectServersEndpoint {
  constructor(
    private readonly handler: SetProjectServersHandler,
    private readonly read: GetProjectServersHandler,
  ) {}

  @Put(':id/mcp-servers')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'setProjectMcpServers',
    description:
      'Makes the MCP servers switched on for the project exactly the ones given: a server left ' +
      'out is switched off. A Run that is working keeps the servers it had.',
  })
  @ZodResponse({ status: 200, type: ProjectMcpServersResponseDto })
  @ApiProblemResponses({
    404: `Unknown project (${MCP_PROBLEM_TYPES.projectNotFound})`,
    409: `More servers than can be registered (${MCP_PROBLEM_TYPES.serverLimit})`,
    422: `A server that is not registered (${MCP_PROBLEM_TYPES.serversUnknown})`,
  })
  async set(@Param('id') projectId: string, @Body() body: SetProjectServersRequestDto) {
    try {
      await this.handler.execute({ projectId, serverIds: body.serverIds });
      const servers = await this.read.execute({ projectId });
      return { serverIds: servers.map((server) => server.id) };
    } catch (error) {
      if (error instanceof ProjectNotFoundError) throw projectNotFound();
      if (error instanceof McpServersUnknownError) throw serversUnknown(error.ids);
      if (error instanceof TooManyServersChosenError) throw serverLimitReached(error.message);
      throw error;
    }
  }
}
