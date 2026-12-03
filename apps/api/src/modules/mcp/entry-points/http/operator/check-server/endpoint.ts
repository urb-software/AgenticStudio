import { Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { CheckServerHandler } from '../../../../application/features/check-server/handler.js';
import { McpServerNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import { MCP_PROBLEM_TYPES, serverNotFound } from '../../shared/problems.js';
import {
  McpConnectionCheckResponseDto,
  toConnectionCheckResponse,
} from '../../shared/server-response.js';

@ApiTags('mcp')
@Controller('mcp/servers')
export class CheckServerEndpoint {
  constructor(private readonly handler: CheckServerHandler) {}

  @Post(':id/check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'checkMcpServer',
    description:
      'Contacts the server from Studio (10 seconds at most, answers read up to 1 MiB, redirects ' +
      'never followed) and keeps the result as its last check. A server that cannot be reached ' +
      'is a failed check (200 with `ok: false`), not an error of this request.',
  })
  @ZodResponse({ status: 200, type: McpConnectionCheckResponseDto })
  @ApiProblemResponses({ 404: `Unknown server (${MCP_PROBLEM_TYPES.serverNotFound})` })
  async check(@Param('id') id: string) {
    try {
      return toConnectionCheckResponse(await this.handler.execute({ id }));
    } catch (error) {
      if (error instanceof McpServerNotFoundError) throw serverNotFound();
      throw error;
    }
  }
}
