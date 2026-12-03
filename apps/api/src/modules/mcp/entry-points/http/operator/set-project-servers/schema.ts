import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** `PUT /api/projects/:id/mcp-servers` body: the whole set, which replaces the one before. */
export const setProjectServersRequestSchema = z
  .strictObject({
    serverIds: z
      .array(z.string().max(64))
      .max(50)
      .describe('The ids of every server to switch on; a server left out is switched off.'),
  })
  .meta({ id: 'SetProjectMcpServersRequest' });

export class SetProjectServersRequestDto extends createZodDto(setProjectServersRequestSchema) {}
