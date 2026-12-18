import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  API_TOKEN_NAME_MAX,
  EXPIRY_RANGE,
  EXPIRY_REQUIRED,
  MAX_TOKEN_PROJECTS,
  NAME_REQUIRED,
  NAME_TOO_LONG,
  PROJECT_INVALID,
  PROJECTS_REQUIRED,
  PROJECTS_TOO_MANY,
} from './api-token-limits.js';
import { DENIAL_REASONS, HISTORY_PAGE_MAX, HISTORY_PAGE_SIZE } from './audit/api-token-audit.js';

/** `POST /api/api-tokens` body; an unknown field is a 400. */
export const createApiTokenRequestSchema = z
  .strictObject({
    name: z
      .string({ error: NAME_REQUIRED })
      .trim()
      .min(1, { error: NAME_REQUIRED })
      .max(API_TOKEN_NAME_MAX, { error: NAME_TOO_LONG })
      .describe('Unique among the active tokens, case aside.'),
    projects: z
      .union(
        [
          z.literal('all'),
          z
            .array(z.uuid({ error: PROJECT_INVALID }))
            .min(1, { error: PROJECTS_REQUIRED })
            .max(MAX_TOKEN_PROJECTS, { error: PROJECTS_TOO_MANY }),
        ],
        { error: PROJECTS_REQUIRED },
      )
      .describe('The Projects the token reaches: "all" (including later ones), or their ids.'),
    expiresAt: z.iso.datetime({ offset: true, error: EXPIRY_REQUIRED }).describe(EXPIRY_RANGE),
  })
  .meta({ id: 'CreateApiTokenRequest' });

export class CreateApiTokenRequestDto extends createZodDto(createApiTokenRequestSchema) {}

const reachSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('all') }),
  z.object({
    kind: z.literal('listed'),
    projects: z
      .array(z.object({ id: z.uuid(), name: z.string() }))
      .describe('The listed Projects that still exist.'),
  }),
]);

/** An API token as the list shows it: never the value or its hash. */
export const apiTokenResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    prefix: z.string().describe('The first 8 characters of the value.'),
    scope: z.literal('read'),
    reach: reachSchema,
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    lastUsedAt: z.iso
      .datetime()
      .nullable()
      .describe('Null until the token is first used; then at most a minute old.'),
    revokedAt: z.iso
      .datetime()
      .nullable()
      .describe('When the token was revoked; null if it was not.'),
    status: z
      .enum(['active', 'expired', 'revoked'])
      .describe('Revoked wins over expired. Only an active token can be revoked.'),
  })
  .meta({ id: 'ApiToken' });

export class ApiTokenResponseDto extends createZodDto(apiTokenResponseSchema) {}

/** `GET /api/api-tokens` response, newest first. */
export const apiTokenListResponseSchema = z
  .object({
    items: z.array(apiTokenResponseSchema),
    accessEnabled: z
      .boolean()
      .describe('False while STUDIO_API_TOKENS_ENABLED is off: every token is then refused.'),
  })
  .meta({ id: 'ApiTokenList' });

export class ApiTokenListResponseDto extends createZodDto(apiTokenListResponseSchema) {}

/** `POST /api/api-tokens` response: the token and its value, which is never returned again. */
export const createdApiTokenResponseSchema = apiTokenResponseSchema
  .extend({ value: z.string().describe('The token value. Shown once; Studio does not keep it.') })
  .meta({ id: 'CreatedApiToken' });

export class CreatedApiTokenResponseDto extends createZodDto(createdApiTokenResponseSchema) {}

/** `POST /api/api-tokens/revoke-all` response. */
export const revokeAllApiTokensResponseSchema = z
  .object({ revoked: z.number().int().min(0).describe('How many active tokens were revoked.') })
  .meta({ id: 'RevokeAllApiTokensResult' });

export class RevokeAllApiTokensResponseDto extends createZodDto(revokeAllApiTokensResponseSchema) {}

/** `GET /api/api-tokens/:id/history` query. */
export const apiTokenHistoryQuerySchema = z
  .strictObject({
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(HISTORY_PAGE_MAX)
      .optional()
      .describe(`Rows per page, at most ${HISTORY_PAGE_MAX}; ${HISTORY_PAGE_SIZE} when left out.`),
    before: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('The `nextCursor` of the page before, to read the older rows.'),
  })
  .meta({ id: 'ApiTokenHistoryQuery' });

export class ApiTokenHistoryQueryDto extends createZodDto(apiTokenHistoryQuerySchema) {}

const historyItemSchema = z
  .object({
    id: z.uuid(),
    occurredAt: z.iso.datetime(),
    actor: z.string().describe('`operator`, or later `operator via token`.'),
    action: z.string().describe('An open set: `token.created`, `request.denied`, ...'),
    result: z.enum(['ok', 'denied']),
    reason: z.enum(DENIAL_REASONS).nullable().describe('Why a request was denied; null otherwise.'),
    project: z
      .object({ id: z.uuid(), name: z.string().nullable() })
      .nullable()
      .describe('The Project the row names, if any; the name is null once it is deleted.'),
    ip: z.string(),
    route: z.string().describe('Method and route pattern, never the raw URL.'),
    correlationId: z.string(),
  })
  .meta({ id: 'ApiTokenHistoryItem' });

/** `GET /api/api-tokens/:id/history` response, newest first. */
export const apiTokenHistoryResponseSchema = z
  .object({
    items: z.array(historyItemSchema),
    nextCursor: z.string().nullable().describe('Pass as `before` for older rows; null at the end.'),
  })
  .meta({ id: 'ApiTokenHistory' });

export class ApiTokenHistoryResponseDto extends createZodDto(apiTokenHistoryResponseSchema) {}
