import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { API_TOKEN_NAME_MAX } from './api-tokens.service.js';

/** `POST /api/api-tokens` body; an unknown field is a 400. */
export const createApiTokenRequestSchema = z
  .strictObject({
    name: z
      .string({ error: 'Enter a name for the token.' })
      .min(1, { error: 'Enter a name for the token.' })
      .max(API_TOKEN_NAME_MAX, { error: `Use at most ${API_TOKEN_NAME_MAX} characters.` })
      .describe('Unique among the active tokens, case aside.'),
    projects: z
      .union(
        [
          z.literal('all'),
          z
            .array(z.uuid({ error: 'A chosen Project is not valid.' }))
            .min(1, { error: 'Choose at least one Project, or all Projects.' })
            .max(100, { error: 'Choose at most 100 Projects, or all Projects.' }),
        ],
        { error: 'Choose at least one Project, or all Projects.' },
      )
      .describe('The Projects the token reaches: "all" (including later ones), or their ids.'),
    expiresAt: z.iso
      .datetime({ offset: true, error: 'Choose when the token expires.' })
      .describe('In the future and at most 365 days from now.'),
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
    status: z.enum(['active', 'expired']),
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
