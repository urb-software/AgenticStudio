import { Controller, Delete, HttpCode, HttpStatus, Param } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { RemoveServerHandler } from '../../../../application/features/remove-server/handler.js';
import { McpServerNotFoundError } from '../../../../domain/errors/mcp-server-errors.js';
import { MCP_PROBLEM_TYPES, serverNotFound } from '../../shared/problems.js';

@ApiTags('mcp')
@Controller('mcp/servers')
export class RemoveServerEndpoint {
  constructor(private readonly handler: RemoveServerHandler) {}

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'removeMcpServer',
    description: 'Deletes the server and its last check.',
  })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiProblemResponses({ 404: `Unknown server (${MCP_PROBLEM_TYPES.serverNotFound})` })
  async remove(@Param('id') id: string): Promise<void> {
    try {
      await this.handler.execute({ id });
    } catch (error) {
      if (error instanceof McpServerNotFoundError) throw serverNotFound();
      throw error;
    }
  }
}
