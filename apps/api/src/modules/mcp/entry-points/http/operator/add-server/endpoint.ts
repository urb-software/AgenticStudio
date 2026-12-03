import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblemResponses } from '../../../../../../platform/http/problem-details.js';
import { AddServerHandler } from '../../../../application/features/add-server/handler.js';
import {
  McpServerLimitReachedError,
  McpServerNameTakenError,
} from '../../../../domain/errors/mcp-server-errors.js';
import { InvalidMcpServerNameError } from '../../../../domain/value-objects/mcp-server-name.js';
import { InvalidMcpServerTokenError } from '../../../../domain/value-objects/mcp-server-token.js';
import { InvalidMcpServerUrlError } from '../../../../domain/value-objects/mcp-server-url.js';
import {
  MCP_PROBLEM_TYPES,
  nameTaken,
  refusedField,
  serverLimitReached,
} from '../../shared/problems.js';
import { McpServerResponseDto, toServerResponse } from '../../shared/server-response.js';
import { AddServerRequestDto } from './schema.js';

@ApiTags('mcp')
@Controller('mcp/servers')
export class AddServerEndpoint {
  constructor(private readonly handler: AddServerHandler) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'createMcpServer',
    description:
      'Registers an MCP server by name and https address, with an optional token kept in the secret store. It is not contacted: use the check.',
  })
  @ZodResponse({ status: 201, type: McpServerResponseDto })
  @ApiProblemResponses({
    409: `At the limit (${MCP_PROBLEM_TYPES.serverLimit}); a taken name is a field error on name`,
  })
  async add(@Body() body: AddServerRequestDto) {
    try {
      return toServerResponse(
        await this.handler.execute({
          name: body.name,
          url: body.url,
          ...(body.token === undefined ? {} : { token: body.token }),
        }),
      );
    } catch (error) {
      if (error instanceof McpServerNameTakenError) throw nameTaken(error.message);
      if (error instanceof McpServerLimitReachedError) throw serverLimitReached(error.message);
      if (error instanceof InvalidMcpServerNameError) throw refusedField('name', error.message);
      if (error instanceof InvalidMcpServerUrlError) throw refusedField('url', error.message);
      if (error instanceof InvalidMcpServerTokenError) throw refusedField('token', error.message);
      throw error;
    }
  }
}
