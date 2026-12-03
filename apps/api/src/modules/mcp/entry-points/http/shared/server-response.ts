import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import type { ConnectionCheckView, ServerView } from '../../../application/server-view.js';

/** What one connection check found; `reason` is Studio's own text and is absent when it passed. */
export const connectionCheckResponseSchema = z
  .object({
    at: z.iso.datetime().describe('When the check ran.'),
    ok: z.boolean().describe('Whether the server answered like an MCP server.'),
    reason: z
      .string()
      .optional()
      .describe("Studio's own short reason the check failed; never text from the server."),
    tools: z
      .array(
        z.object({
          name: z.string().describe('Text from the server: show it as plain text.'),
          description: z.string().describe('Text from the server: show it as plain text.'),
        }),
      )
      .describe('The tools the server listed, bounded; empty when the check failed.'),
  })
  .meta({ id: 'McpConnectionCheck' });

export class McpConnectionCheckResponseDto extends createZodDto(connectionCheckResponseSchema) {}

/** A registered server in API responses (add, edit and list items); within this module only. */
export const serverResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    url: z.string().describe('The https address Studio contacts.'),
    lastCheck: connectionCheckResponseSchema
      .nullable()
      .describe(
        'The last connection check; null when none ran, or the address or the token changed since.',
      ),
    hasToken: z.boolean().describe('Whether a token is kept for the server; it is never returned.'),
  })
  .meta({ id: 'McpServer' });

export class McpServerResponseDto extends createZodDto(serverResponseSchema) {}

export type McpServerResponse = z.infer<typeof serverResponseSchema>;

export function toConnectionCheckResponse(
  check: ConnectionCheckView,
): z.infer<typeof connectionCheckResponseSchema> {
  return {
    at: check.at.toISOString(),
    ok: check.ok,
    ...(check.reason === null ? {} : { reason: check.reason }),
    tools: check.tools.map((tool) => ({ name: tool.name, description: tool.description })),
  };
}

export function toServerResponse(server: ServerView): McpServerResponse {
  return {
    id: server.id,
    name: server.name,
    url: server.url,
    lastCheck: server.lastCheck ? toConnectionCheckResponse(server.lastCheck) : null,
    hasToken: server.hasToken,
  };
}
