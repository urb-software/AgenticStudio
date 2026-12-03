import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  mcpServerNameSchema,
  mcpServerTokenSchema,
  mcpServerUrlSchema,
} from '../add-server/schema.js';

/** `PATCH /api/mcp/servers/:id` body: the fields to change; at least one. */
export const updateServerRequestSchema = z
  .strictObject({
    name: mcpServerNameSchema.optional().describe('The new name; unique.'),
    url: mcpServerUrlSchema.optional().describe('The new https address; it clears the last check.'),
    token: mcpServerTokenSchema
      .nullable()
      .optional()
      .describe(
        'Write only. A string replaces the token, null removes it, absent leaves it as it is; ' +
          'a changed token clears the last check. Never returned.',
      ),
  })
  .refine(
    (request) =>
      request.name !== undefined || request.url !== undefined || request.token !== undefined,
    { path: ['name'], message: 'Change the name, the address or the token.' },
  )
  .meta({ id: 'UpdateMcpServerRequest' });

export class UpdateServerRequestDto extends createZodDto(updateServerRequestSchema) {}
