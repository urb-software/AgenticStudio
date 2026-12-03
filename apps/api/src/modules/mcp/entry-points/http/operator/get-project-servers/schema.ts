import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** The servers switched on for a project, as ids; `GET` and `PUT /api/projects/:id/mcp-servers`. */
export const projectMcpServersResponseSchema = z
  .object({
    serverIds: z.array(z.uuid()).describe('The registered servers switched on for the project.'),
  })
  .meta({ id: 'ProjectMcpServers' });

export class ProjectMcpServersResponseDto extends createZodDto(projectMcpServersResponseSchema) {}
