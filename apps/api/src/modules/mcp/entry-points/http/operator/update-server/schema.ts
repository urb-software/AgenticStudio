import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { mcpServerNameSchema, mcpServerUrlSchema } from '../add-server/schema.js';

/** `PATCH /api/mcp/servers/:id` body: the fields to change; at least one. */
export const updateServerRequestSchema = z
  .strictObject({
    name: mcpServerNameSchema.optional().describe('The new name; unique.'),
    url: mcpServerUrlSchema.optional().describe('The new https address; it clears the last check.'),
  })
  .refine((request) => request.name !== undefined || request.url !== undefined, {
    path: ['name'],
    message: 'Change the name or the address.',
  })
  .meta({ id: 'UpdateMcpServerRequest' });

export class UpdateServerRequestDto extends createZodDto(updateServerRequestSchema) {}
