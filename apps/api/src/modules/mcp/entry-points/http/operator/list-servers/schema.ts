import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { serverResponseSchema } from '../../shared/server-response.js';

/** `GET /api/mcp/servers` response, by name; an empty `items` means none registered. */
export const serverListResponseSchema = z
  .object({ items: z.array(serverResponseSchema) })
  .meta({ id: 'McpServerList' });

export class McpServerListResponseDto extends createZodDto(serverListResponseSchema) {}
