import { Body, Controller, Get, Header, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { ApiProblemResponses } from '../../http/problem-details.js';
import {
  ApiTokenListResponseDto,
  CreateApiTokenRequestDto,
  CreatedApiTokenResponseDto,
  type apiTokenResponseSchema,
} from './api-tokens.schema.js';
import {
  API_TOKEN_LIMIT_PROBLEM,
  type ApiTokenView,
  ApiTokensService,
} from './api-tokens.service.js';
import type { z } from 'zod';

function toResponse(token: ApiTokenView): z.infer<typeof apiTokenResponseSchema> {
  return {
    id: token.id,
    name: token.name,
    prefix: token.prefix,
    scope: token.scope,
    reach: token.reach,
    createdAt: token.createdAt.toISOString(),
    expiresAt: token.expiresAt.toISOString(),
    lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
    status: token.status,
  };
}

/**
 * Create and list API tokens. Session only: nothing here is marked for another credential, so
 * `SessionGuard` answers 401 to a worker, controller or API token, and to no credential.
 */
@ApiTags('api-tokens')
@Controller('api-tokens')
export class ApiTokensController {
  constructor(
    private readonly tokens: ApiTokensService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    operationId: 'createApiToken',
    description:
      'Creates a read-only API token. The answer carries the value once; Studio stores only its hash.',
  })
  @ZodResponse({ status: 201, type: CreatedApiTokenResponseDto })
  @ApiProblemResponses({
    400: 'A field is refused (name, projects or expiresAt)',
    409: `20 tokens are active (${API_TOKEN_LIMIT_PROBLEM}), or a field error on name for a taken name`,
  })
  async create(@Body() body: CreateApiTokenRequestDto) {
    const { value, token } = await this.tokens.create({
      name: body.name,
      projects: body.projects,
      expiresAt: new Date(body.expiresAt),
    });
    return { ...toResponse(token), value };
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    operationId: 'listApiTokens',
    description:
      'The API tokens, newest first, without their values, and whether token access is switched on.',
  })
  @ZodResponse({ status: 200, type: ApiTokenListResponseDto })
  async list() {
    return {
      items: (await this.tokens.list()).map(toResponse),
      accessEnabled: this.config.apiTokensEnabled,
    };
  }
}
