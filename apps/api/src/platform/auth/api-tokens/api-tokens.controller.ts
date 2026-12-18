import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import type { HttpRequest } from '../http-types.js';
import { ApiProblemResponses } from '../../http/problem-details.js';
import { auditOriginOf } from './audit/audit-origin.js';
import {
  ApiTokenHistoryQueryDto,
  ApiTokenHistoryResponseDto,
  ApiTokenListResponseDto,
  ApiTokenResponseDto,
  CreateApiTokenRequestDto,
  CreatedApiTokenResponseDto,
  RevokeAllApiTokensResponseDto,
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
    revokedAt: token.revokedAt?.toISOString() ?? null,
    status: token.status,
  };
}

/** API tokens, session only: `SessionGuard` answers 401 to any other credential. */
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
  async create(@Body() body: CreateApiTokenRequestDto, @Req() request: HttpRequest) {
    const { value, token } = await this.tokens.create(
      { name: body.name, projects: body.projects, expiresAt: new Date(body.expiresAt) },
      auditOriginOf(request),
    );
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

  @Post('revoke-all')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    operationId: 'revokeAllApiTokens',
    description:
      'Revokes every active token at one time. Expired and revoked tokens are left as they are.',
  })
  @ZodResponse({ status: 200, type: RevokeAllApiTokensResponseDto })
  async revokeAll(@Req() request: HttpRequest) {
    return this.tokens.revokeAll(auditOriginOf(request));
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    operationId: 'revokeApiToken',
    description:
      'Revokes the token at once. A token that is already revoked or expired is returned unchanged.',
  })
  @ZodResponse({ status: 200, type: ApiTokenResponseDto })
  @ApiProblemResponses({ 404: 'No token has this id' })
  async revoke(@Param('id') id: string, @Req() request: HttpRequest) {
    return toResponse(await this.tokens.revoke(id, auditOriginOf(request)));
  }

  /** Read only, and session only like the rest: no endpoint changes or deletes an audit row. */
  @Get(':id/history')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    operationId: 'listApiTokenHistory',
    description:
      'The audit rows of one token (lifecycle events and denied requests), newest first, a page at a time.',
  })
  @ZodResponse({ status: 200, type: ApiTokenHistoryResponseDto })
  @ApiProblemResponses({ 400: 'The page marker is not valid', 404: 'No token has this id' })
  async history(@Param('id') id: string, @Query() query: ApiTokenHistoryQueryDto) {
    const page = await this.tokens.history(id, query);
    return {
      items: page.items.map((row) => ({
        id: row.id,
        occurredAt: row.occurredAt.toISOString(),
        actor: row.actor,
        action: row.action,
        result: row.result,
        reason: row.reason,
        project: row.project,
        ip: row.ip,
        route: row.route,
        correlationId: row.correlationId,
      })),
      nextCursor: page.nextCursor,
    };
  }
}
