import { Body, Controller, HttpCode, HttpStatus, Param, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { UpdateServerHandler } from '../../../../application/features/update-server/handler.js';
import {
  McpServerNameTakenError,
  McpServerNotFoundError,
} from '../../../../domain/errors/mcp-server-errors.js';
import { InvalidMcpServerNameError } from '../../../../domain/value-objects/mcp-server-name.js';
import { InvalidMcpServerTokenError } from '../../../../domain/value-objects/mcp-server-token.js';
import { InvalidMcpServerUrlError } from '../../../../domain/value-objects/mcp-server-url.js';
import {
  MCP_PROBLEM_TYPES,
  nameTaken,
  refusedField,
  serverNotFound,
} from '../../shared/problems.js';
import { McpServerResponseDto, toServerResponse } from '../../shared/server-response.js';
import { UpdateServerRequestDto } from './schema.js';

@ApiTags('mcp')
@Controller('mcp/servers')
export class UpdateServerEndpoint {
  constructor(private readonly handler: UpdateServerHandler) {}

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'updateMcpServer',
    description:
      'Changes the name, the address and/or the token; a new address or token clears the last check.',
  })
  @ZodResponse({ status: 200, type: McpServerResponseDto })
  @ApiProblemResponses({
    404: `Unknown server (${MCP_PROBLEM_TYPES.serverNotFound})`,
    409: 'A taken name is a field error on name',
  })
  async update(@Param('id') id: string, @Body() body: UpdateServerRequestDto) {
    try {
      return toServerResponse(
        await this.handler.execute({
          id,
          name: body.name,
          url: body.url,
          ...(body.token === undefined ? {} : { token: body.token }),
        }),
      );
    } catch (error) {
      if (error instanceof McpServerNotFoundError) throw serverNotFound();
      if (error instanceof McpServerNameTakenError) throw nameTaken(error.message);
      if (error instanceof InvalidMcpServerNameError) throw refusedField('name', error.message);
      if (error instanceof InvalidMcpServerUrlError) throw refusedField('url', error.message);
      if (error instanceof InvalidMcpServerTokenError) throw refusedField('token', error.message);
      throw error;
    }
  }
}
