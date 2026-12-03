import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  InvalidMcpServerNameError,
  McpServerName,
} from '../../../../domain/value-objects/mcp-server-name.js';
import { McpServerUrl } from '../../../../domain/value-objects/mcp-server-url.js';

/** The name's form, from the domain; the address is judged by the domain as a whole. */
export const mcpServerNameSchema = z
  .string()
  .regex(McpServerName.PATTERN, { error: new InvalidMcpServerNameError().message });

export const mcpServerUrlSchema = z
  .string()
  .min(1, { error: 'Enter the address of the server.' })
  .max(McpServerUrl.MAX_LENGTH, { error: 'The address is too long.' });

/** The token's form is judged by the domain, so a refusal never repeats the token. */
export const mcpServerTokenSchema = z.string().max(8192, { error: 'The token is too long.' });

/** `POST /api/mcp/servers` body; an unknown field is a 400. */
export const addServerRequestSchema = z
  .strictObject({
    name: mcpServerNameSchema.describe(
      'Lower-case letters, digits and "-", starting with a letter, at most 32. Unique.',
    ),
    url: mcpServerUrlSchema.describe(
      'An absolute https address without user name, password or fragment.',
    ),
    token: mcpServerTokenSchema
      .optional()
      .describe(
        'Write only: kept in the secret store and never returned. 1 to 4096 printable ASCII ' +
          'characters without spaces and without "${". An agent in a Run can read it.',
      ),
  })
  .meta({ id: 'CreateMcpServerRequest' });

export class AddServerRequestDto extends createZodDto(addServerRequestSchema) {}
