import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ListServersHandler } from '../../../../application/features/list-servers/handler.js';
import { toServerResponse } from '../../shared/server-response.js';
import { McpServerListResponseDto } from './schema.js';

@ApiTags('mcp')
@Controller('mcp/servers')
export class ListServersEndpoint {
  constructor(private readonly handler: ListServersHandler) {}

  @Get()
  @ApiOperation({
    operationId: 'listMcpServers',
    description: 'The registered MCP servers by name, each with the result of its last check.',
  })
  @ZodResponse({ status: 200, type: McpServerListResponseDto })
  async list() {
    return { items: (await this.handler.execute()).map(toServerResponse) };
  }
}
